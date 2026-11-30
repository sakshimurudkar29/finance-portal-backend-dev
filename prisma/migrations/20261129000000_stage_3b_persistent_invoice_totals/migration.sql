-- ============================================================================
-- STAGE 3B: PERSISTENT INVOICE TOTALS & HISTORICAL BACKFILL (v3.2.1)
-- Migration Name: 20261129000000_stage_3b_persistent_invoice_totals
-- Target Database: Local Disposable Sandbox (localhost:5433/zyoris_test)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. STRICT DATABASE TARGETING & RUNTIME ENVIRONMENT SAFEGUARDS
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  v_db_name TEXT := current_database();
  v_user TEXT := current_user;
  v_port INT := inet_server_port();
  v_server_addr INET := inet_server_addr();
BEGIN
  -- 1. Database Name Assertion
  IF v_db_name != 'zyoris_test' THEN
    RAISE EXCEPTION 'CRITICAL SECURITY ABORT: Database name must strictly be "zyoris_test". Current database is "%". Execution halted.', v_db_name;
  END IF;

  -- 2. Database Role Assertion
  IF v_user != 'test' THEN
    RAISE EXCEPTION 'CRITICAL SECURITY ABORT: Database role must strictly be the isolated "test" role. Current role is "%". Execution halted.', v_user;
  END IF;

  -- 3. Port Assertion
  IF v_port IS NOT NULL AND v_port != 5433 THEN
    RAISE EXCEPTION 'CRITICAL SECURITY ABORT: Database port must strictly be 5433 (localhost:5433). Current port is %. Execution halted.', v_port;
  END IF;

  -- 4. Server Address Loopback Assertion
  IF v_server_addr IS NOT NULL AND NOT (v_server_addr <<= '127.0.0.0/8'::inet OR v_server_addr = '::1'::inet) THEN
    RAISE EXCEPTION 'CRITICAL SECURITY ABORT: Connection must be on loopback address (127.0.0.1 or ::1). Current server address is %. Execution halted.', v_server_addr;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. PRE-FLIGHT CHECK & SCHEMA DIAGNOSTIC AUDIT GUARD
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "_migration_markers" (
  "id" VARCHAR(128) PRIMARY KEY,
  "migration_name" VARCHAR(255) NOT NULL,
  "status" VARCHAR(32) NOT NULL, -- 'STARTED', 'COMPLETED', 'FAILED'
  "started_at" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "completed_at" TIMESTAMPTZ NULL,
  "details" JSONB NULL
);

-- Missing-Column Protected Diagnostic Guard:
DO $$
DECLARE
  v_required_cols TEXT[] := ARRAY['subtotal', 'isLegacyRecord', 'reconciliationStatus', 'totalAmount'];
  v_existing_cols_count INT;
  v_completed_marker BOOLEAN := false;
  v_unreconciled_count INT;
  v_marker_table_exists BOOLEAN;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = '_migration_markers'
  ) INTO v_marker_table_exists;

  IF v_marker_table_exists THEN
    SELECT EXISTS (
      SELECT 1 FROM "_migration_markers" 
      WHERE "id" = 'stage_3b_persistent_invoice_totals' AND "status" = 'COMPLETED'
    ) INTO v_completed_marker;
  END IF;

  SELECT COUNT(*) INTO v_existing_cols_count
  FROM information_schema.columns
  WHERE table_name = 'Invoice' AND column_name = ANY(v_required_cols);

  -- If some or all Stage 3B columns exist but migration was never marked COMPLETED:
  IF v_existing_cols_count > 0 AND NOT v_completed_marker THEN
    IF v_existing_cols_count = ARRAY_LENGTH(v_required_cols, 1) THEN
      EXECUTE 'SELECT COUNT(*) FROM "Invoice" WHERE "isLegacyRecord" = true AND "reconciliationStatus" = ''PENDING_AUDIT'' AND "totalAmount" IS NULL'
      INTO v_unreconciled_count;

      IF v_unreconciled_count > 0 THEN
        RAISE EXCEPTION 'CRITICAL: Previous Stage 3B migration was interrupted. % unverified legacy invoices exist without a COMPLETED marker. Automatic resumption halted to protect financial integrity.', v_unreconciled_count;
      END IF;
    ELSE
      RAISE EXCEPTION 'CRITICAL: Incomplete schema state detected (% of % Stage 3B columns exist on "Invoice") without a COMPLETED marker. Manual rollback or schema recovery required.', v_existing_cols_count, ARRAY_LENGTH(v_required_cols, 1);
    END IF;
  END IF;
END $$;

INSERT INTO "_migration_markers" ("id", "migration_name", "status", "started_at")
VALUES ('stage_3b_persistent_invoice_totals', 'Stage 3B Persistent Invoice Totals Backfill', 'STARTED', NOW())
ON CONFLICT ("id") DO UPDATE SET "status" = 'STARTED', "started_at" = NOW(), "completed_at" = NULL;

-- ----------------------------------------------------------------------------
-- 2. PRE-MIGRATION SNAPSHOT CUTOFF (TEMPORAL BOUNDARY, DURABLE MARKER & CONCURRENCY PROTECTION)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS "_stage_3b_legacy_invoice_cutoff" (
  "invoiceId" TEXT PRIMARY KEY,
  "snapshotAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Mutual exclusion via PostgreSQL transaction-level advisory lock and durable completion marker
DO $$
DECLARE
  v_marker_status TEXT;
  v_inserted_count INT := 0;
BEGIN
  -- 1. Acquire transaction advisory lock to serialize concurrent snapshot executions:
  PERFORM pg_advisory_xact_lock(hashtext('stage_3b_legacy_cutoff_snapshot'));

  -- 2. Inspect durable snapshot marker status:
  SELECT "status" INTO v_marker_status
  FROM "_migration_markers"
  WHERE "id" = 'stage_3b_cutoff_snapshot';

  -- 3. If marker is ALREADY COMPLETED, skip insertion to preserve temporal immutability and original metadata:
  IF v_marker_status = 'COMPLETED' THEN
    RAISE NOTICE 'Stage 3B legacy cutoff snapshot already completed. Skipping snapshot population to protect post-migration invoices and preserve original metadata.';
  ELSE
    -- 4. Initial execution (missing marker) or recovery from interrupted (STARTED/RUNNING) snapshot:
    INSERT INTO "_stage_3b_legacy_invoice_cutoff" ("invoiceId", "snapshotAt")
    SELECT "id", NOW() FROM "Invoice"
    ON CONFLICT ("invoiceId") DO NOTHING;

    GET DIAGNOSTICS v_inserted_count = ROW_COUNT;

    -- 5. Record durable completion marker (handles missing or interrupted STARTED/RUNNING markers).
    -- Protected by WHERE status != 'COMPLETED' to strictly prevent overwriting existing completed_at or details.
    INSERT INTO "_migration_markers" ("id", "migration_name", "status", "started_at", "completed_at", "details")
    VALUES (
      'stage_3b_cutoff_snapshot',
      'Stage 3B Legacy Invoice Cutoff Snapshot',
      'COMPLETED',
      NOW(),
      NOW(),
      jsonb_build_object('captured_count', v_inserted_count, 'table_was_empty', (v_inserted_count = 0))
    )
    ON CONFLICT ("id") DO UPDATE
      SET "status" = 'COMPLETED',
          "completed_at" = NOW(),
          "details" = jsonb_build_object('captured_count', v_inserted_count, 'table_was_empty', (v_inserted_count = 0))
      WHERE "_migration_markers"."status" != 'COMPLETED';

    RAISE NOTICE 'Stage 3B legacy cutoff snapshot captured (% pre-migration invoices). Durable marker recorded.', v_inserted_count;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. PREREQUISITE ENUMS (IDEMPOTENT CREATION)
-- ----------------------------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE "TaxStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'EXEMPT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "ReconciliationStatus" AS ENUM ('RECONCILED', 'PENDING_AUDIT', 'DISCREPANCY', 'MULTIPLE_AUDIT_ISSUES');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FIXED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TYPE "InvoiceStatus" ADD VALUE IF NOT EXISTS 'PARTIALLY_PAID';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 4. SCHEMA ALTERATIONS: PRICE WIDENING & FINANCIAL METADATA COLUMNS
-- ----------------------------------------------------------------------------

-- Widen InvoiceItem.price to DECIMAL(15, 4) cleanly stripping IEEE 754 binary noise
ALTER TABLE "InvoiceItem"
  ALTER COLUMN "price" TYPE DECIMAL(15, 4) USING ROUND("price"::numeric, 4);

ALTER TABLE "InvoiceItem"
  ADD COLUMN IF NOT EXISTS "discount" DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5, 2) NULL,
  ADD COLUMN IF NOT EXISTS "taxAmount" DECIMAL(15, 2) NULL,
  ADD COLUMN IF NOT EXISTS "total" DECIMAL(15, 2) NULL;

-- Both Prisma schema and PostgreSQL share DEFAULT false
ALTER TABLE "Invoice"
  ADD COLUMN IF NOT EXISTS "subtotal" DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "discountType" "DiscountType" NULL,
  ADD COLUMN IF NOT EXISTS "discountValue" DECIMAL(15, 2) NULL,
  ADD COLUMN IF NOT EXISTS "taxRate" DECIMAL(5, 2) NULL,
  ADD COLUMN IF NOT EXISTS "taxAmount" DECIMAL(15, 2) NULL,
  ADD COLUMN IF NOT EXISTS "totalAmount" DECIMAL(15, 2) NULL,
  ADD COLUMN IF NOT EXISTS "candidateTotalAmount" DECIMAL(15, 2) NULL,
  ADD COLUMN IF NOT EXISTS "paidAmount" DECIMAL(15, 2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS "balanceDue" DECIMAL(15, 2) NULL,
  ADD COLUMN IF NOT EXISTS "taxStatus" "TaxStatus" NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN IF NOT EXISTS "reconciliationStatus" "ReconciliationStatus" NOT NULL DEFAULT 'PENDING_AUDIT',
  ADD COLUMN IF NOT EXISTS "reconciliationNotes" TEXT NULL,
  ADD COLUMN IF NOT EXISTS "isLegacyRecord" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "Invoice_taxStatus_idx" ON "Invoice"("taxStatus");
CREATE INDEX IF NOT EXISTS "Invoice_reconciliationStatus_idx" ON "Invoice"("reconciliationStatus");

-- ----------------------------------------------------------------------------
-- 5. BACKFILL STEP 1: INVOICE ITEM TOTALS WITH PROPORTIONAL INVOICE DISCOUNT ALLOCATION
-- ----------------------------------------------------------------------------

WITH item_base AS (
  SELECT
    ii."id",
    ii."invoiceId",
    ii."quantity",
    ii."price",
    -- Clamped line discount percentage between 0.00 and 100.00
    LEAST(100.00, GREATEST(0.00, COALESCE(ii."discount", 0.00))) AS clean_discount,
    -- Tax rate validation: negative or >100% is invalid/NULL
    CASE
      WHEN ii."taxRate" >= 0.00 AND ii."taxRate" <= 100.00 THEN ii."taxRate"
      ELSE NULL
    END AS clean_tax_rate,
    ROUND(ii."quantity" * ii."price", 2) AS line_gross,
    ROUND((ii."quantity" * ii."price") * (LEAST(100.00, GREATEST(0.00, COALESCE(ii."discount", 0.00))) / 100.00), 2) AS line_disc,
    ROUND(ii."quantity" * ii."price", 2) - ROUND((ii."quantity" * ii."price") * (LEAST(100.00, GREATEST(0.00, COALESCE(ii."discount", 0.00))) / 100.00), 2) AS line_net_pre
  FROM "InvoiceItem" ii
  WHERE ii."quantity" > 0 AND ii."price" >= 0
    AND ii."invoiceId" IN (SELECT "invoiceId" FROM "_stage_3b_legacy_invoice_cutoff")
),
invoice_basis AS (
  SELECT
    ib."invoiceId",
    SUM(ib.line_gross) AS line_subtotal,
    SUM(ib.line_disc) AS total_line_disc,
    SUM(ib.line_net_pre) AS net_eligible,
    COUNT(*) AS eligible_item_count
  FROM item_base ib
  GROUP BY ib."invoiceId"
),
invoice_discount_calc AS (
  SELECT
    i."id" AS "invoiceId",
    COALESCE(ib.line_subtotal, 0.00) AS subtotal,
    COALESCE(ib.total_line_disc, 0.00) AS line_discounts,
    COALESCE(ib.net_eligible, 0.00) AS net_eligible,
    COALESCE(ib.eligible_item_count, 0) AS eligible_item_count,
    LEAST(
      GREATEST(0.00, COALESCE(ib.net_eligible, 0.00)),
      CASE
        WHEN i."discountType" = 'PERCENTAGE' AND i."discountValue" IS NOT NULL THEN
          ROUND(GREATEST(0.00, COALESCE(ib.net_eligible, 0.00)) * (LEAST(100.00, GREATEST(0.00, i."discountValue")) / 100.00), 2)
        WHEN i."discountType" = 'FIXED' AND i."discountValue" IS NOT NULL THEN
          ROUND(GREATEST(0.00, i."discountValue"), 2)
        ELSE 0.00
      END
    ) AS capped_invoice_discount
  FROM "Invoice" i
  LEFT JOIN invoice_basis ib ON i."id" = ib."invoiceId"
  WHERE i."id" IN (SELECT "invoiceId" FROM "_stage_3b_legacy_invoice_cutoff")
),
item_ranked AS (
  SELECT
    ib.*,
    idc.net_eligible,
    idc.capped_invoice_discount,
    ROW_NUMBER() OVER (PARTITION BY ib."invoiceId" ORDER BY ib."id") AS item_rank,
    COUNT(*) OVER (PARTITION BY ib."invoiceId") AS total_eligible_items
  FROM item_base ib
  JOIN invoice_discount_calc idc ON ib."invoiceId" = idc."invoiceId"
),
item_allocations AS (
  SELECT
    ir."id",
    ir."invoiceId",
    ir.line_net_pre,
    ir.clean_tax_rate,
    -- Non-negative, bounded discount allocation
    CASE
      WHEN ir.net_eligible > 0 AND ir.capped_invoice_discount > 0 THEN
        CASE
          WHEN ir.item_rank = ir.total_eligible_items THEN
            GREATEST(0.00, LEAST(
              ir.line_net_pre,
              ir.capped_invoice_discount - COALESCE(
                SUM(ROUND(ir.capped_invoice_discount * (ir.line_net_pre / ir.net_eligible), 2))
                OVER (PARTITION BY ir."invoiceId" ORDER BY ir.item_rank ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),
                0.00
              )
            ))
          ELSE
            LEAST(ir.line_net_pre, ROUND(ir.capped_invoice_discount * (ir.line_net_pre / ir.net_eligible), 2))
        END
      ELSE 0.00
    END AS allocated_inv_disc
  FROM item_ranked ir
),
item_final AS (
  SELECT
    ia."id",
    ia."invoiceId",
    (ia.line_net_pre - ia.allocated_inv_disc) AS final_net,
    CASE
      WHEN ia.clean_tax_rate IS NOT NULL THEN
        ROUND((ia.line_net_pre - ia.allocated_inv_disc) * (ia.clean_tax_rate / 100.00), 2)
      ELSE NULL
    END AS final_tax,
    CASE
      WHEN ia.clean_tax_rate IS NOT NULL THEN
        (ia.line_net_pre - ia.allocated_inv_disc) + ROUND((ia.line_net_pre - ia.allocated_inv_disc) * (ia.clean_tax_rate / 100.00), 2)
      ELSE NULL
    END AS final_total
  FROM item_allocations ia
)
UPDATE "InvoiceItem" ii
SET
  "taxAmount" = it.final_tax,
  "total" = it.final_total
FROM item_final it
WHERE ii."id" = it."id";

-- Clear taxAmount and total for invalid items (quantity <= 0 or price < 0 or invalid taxRate)
UPDATE "InvoiceItem"
SET "taxAmount" = NULL, "total" = NULL
WHERE ("quantity" <= 0 OR "price" < 0 OR "taxRate" < 0.00 OR "taxRate" > 100.00)
  AND "invoiceId" IN (SELECT "invoiceId" FROM "_stage_3b_legacy_invoice_cutoff");

-- ----------------------------------------------------------------------------
-- 6. BACKFILL STEP 2: INVOICE AGGREGATES, HISTORICAL TOTAL PRESERVATION & AUDIT
-- ----------------------------------------------------------------------------

WITH item_metrics AS (
  SELECT
    ii."invoiceId",
    COUNT(*) AS total_items,
    COUNT(*) FILTER (WHERE ii."quantity" > 0 AND ii."price" >= 0) AS valid_items,
    COUNT(*) FILTER (WHERE ii."quantity" <= 0 OR ii."price" < 0) AS invalid_items,
    COUNT(*) FILTER (WHERE ii."quantity" > 0 AND ii."price" >= 0 AND ii."taxRate" IS NOT NULL AND ii."taxRate" >= 0.00 AND ii."taxRate" <= 100.00) AS valid_taxed_items,
    COUNT(*) FILTER (WHERE ii."quantity" > 0 AND ii."price" >= 0 AND ii."taxRate" > 0.00 AND ii."taxRate" <= 100.00) AS valid_positive_tax_items,
    COALESCE(SUM(ROUND(ii."quantity" * ii."price", 2)) FILTER (WHERE ii."quantity" > 0 AND ii."price" >= 0), 0.00) AS line_subtotal,
    COALESCE(SUM(ROUND((ii."quantity" * ii."price") * (LEAST(100.00, GREATEST(0.00, COALESCE(ii."discount", 0.00))) / 100.00), 2)) FILTER (WHERE ii."quantity" > 0 AND ii."price" >= 0), 0.00) AS line_discounts,
    COALESCE(SUM(ii."taxAmount") FILTER (WHERE ii."quantity" > 0 AND ii."price" >= 0), 0.00) AS sum_item_taxes,
    COALESCE(SUM(ii."total") FILTER (WHERE ii."quantity" > 0 AND ii."price" >= 0), 0.00) AS sum_item_totals
  FROM "InvoiceItem" ii
  WHERE ii."invoiceId" IN (SELECT "invoiceId" FROM "_stage_3b_legacy_invoice_cutoff")
  GROUP BY ii."invoiceId"
),
settled_payments AS (
  SELECT
    p."invoiceId",
    -- ONLY genuinely settled 'PAID' payments contribute to settled funds
    COALESCE(SUM(ROUND(CAST(p."amount" AS NUMERIC), 2)) FILTER (WHERE p."status" = 'PAID'), 0.00) AS total_settled_paid
  FROM "Payment" p
  WHERE p."invoiceId" IN (SELECT "invoiceId" FROM "_stage_3b_legacy_invoice_cutoff")
  GROUP BY p."invoiceId"
),
invoice_calculations AS (
  SELECT
    i."id" AS "invoiceId",
    COALESCE(im.line_subtotal, 0.00) AS calc_subtotal,
    COALESCE(im.total_items, 0) AS total_items,
    COALESCE(im.invalid_items, 0) AS invalid_items,
    COALESCE(im.valid_items, 0) AS valid_items,
    COALESCE(im.valid_positive_tax_items, 0) AS valid_positive_tax_items,
    (COALESCE(im.invalid_items, 0) = 0) AS calc_has_valid_quantities,
    -- All valid items have explicit taxRate (zero-item invoices lack supplies and are NOT tax-verified)
    (COALESCE(im.total_items, 0) > 0 AND COALESCE(im.valid_items, 0) > 0 AND COALESCE(im.valid_taxed_items, 0) = COALESCE(im.valid_items, 0)) AS calc_is_tax_fully_verified,
    COALESCE(im.line_discounts, 0.00) + LEAST(
      GREATEST(0.00, COALESCE(im.line_subtotal, 0.00) - COALESCE(im.line_discounts, 0.00)),
      CASE
        WHEN i."discountType" = 'PERCENTAGE' AND i."discountValue" IS NOT NULL THEN
          ROUND(GREATEST(0.00, COALESCE(im.line_subtotal, 0.00) - COALESCE(im.line_discounts, 0.00)) * (LEAST(100.00, GREATEST(0.00, i."discountValue")) / 100.00), 2)
        WHEN i."discountType" = 'FIXED' AND i."discountValue" IS NOT NULL THEN
          ROUND(GREATEST(0.00, i."discountValue"), 2)
        ELSE 0.00
      END
    ) AS calc_effective_discount,
    COALESCE(im.sum_item_taxes, 0.00) AS calc_tax_amount,
    COALESCE(im.sum_item_totals, 0.00) AS calc_total_amount,
    COALESCE(sp.total_settled_paid, 0.00) AS calc_settled_paid
  FROM "Invoice" i
  LEFT JOIN item_metrics im ON i."id" = im."invoiceId"
  LEFT JOIN settled_payments sp ON i."id" = sp."invoiceId"
  WHERE i."id" IN (SELECT "invoiceId" FROM "_stage_3b_legacy_invoice_cutoff")
)
UPDATE "Invoice" i
SET
  "isLegacyRecord" = true,
  "subtotal" = c.calc_subtotal,
  "discountAmount" = c.calc_effective_discount,
  "paidAmount" = c.calc_settled_paid,
  "taxAmount" = CASE
    WHEN c.total_items = 0 THEN NULL
    WHEN c.calc_is_tax_fully_verified AND c.calc_has_valid_quantities THEN c.calc_tax_amount
    ELSE NULL
  END,
  -- Candidate Total: Stores newly calculated line items sum (withheld if zero items or unverified tax)
  "candidateTotalAmount" = CASE
    WHEN c.total_items = 0 THEN NULL
    WHEN c.calc_is_tax_fully_verified AND c.calc_has_valid_quantities THEN c.calc_total_amount
    ELSE NULL
  END,
  -- Authoritative Total: NEVER overwrite historical stored total!
  "totalAmount" = CASE
    -- 1. If historical stored total exists (including legitimate 0.00!), PRESERVE IT:
    WHEN i."totalAmount" IS NOT NULL THEN i."totalAmount"
    -- 2. If zero items, lacks supply specifications -> withhold total (NULL):
    WHEN c.total_items = 0 THEN NULL
    -- 3. If no historical total existed, assign calculated total if verified:
    WHEN c.calc_is_tax_fully_verified AND c.calc_has_valid_quantities THEN c.calc_total_amount
    -- 4. Otherwise withhold total (NULL):
    ELSE NULL
  END,
  -- Balance Due: computed strictly against preserved authoritative total
  "balanceDue" = CASE
    WHEN i."totalAmount" IS NOT NULL THEN
      GREATEST(0.00, i."totalAmount" - c.calc_settled_paid)
    WHEN c.total_items = 0 THEN NULL
    WHEN c.calc_is_tax_fully_verified AND c.calc_has_valid_quantities THEN
      GREATEST(0.00, c.calc_total_amount - c.calc_settled_paid)
    ELSE NULL
  END,
  -- Tax Status: Zero-item invoices lack supplies and must NOT be marked EXEMPT without a business rule
  "taxStatus" = CASE
    WHEN c.total_items = 0 THEN 'UNVERIFIED'::"TaxStatus"
    WHEN NOT c.calc_is_tax_fully_verified OR NOT c.calc_has_valid_quantities THEN 'UNVERIFIED'::"TaxStatus"
    WHEN c.valid_positive_tax_items = 0 THEN 'EXEMPT'::"TaxStatus"
    ELSE 'VERIFIED'::"TaxStatus"
  END,
  "reconciliationStatus" = CASE
    WHEN c.total_items = 0 THEN 'PENDING_AUDIT'::"ReconciliationStatus"
    WHEN NOT c.calc_has_valid_quantities AND NOT c.calc_is_tax_fully_verified THEN 'MULTIPLE_AUDIT_ISSUES'::"ReconciliationStatus"
    WHEN NOT c.calc_has_valid_quantities THEN 'PENDING_AUDIT'::"ReconciliationStatus"
    WHEN NOT c.calc_is_tax_fully_verified THEN 'PENDING_AUDIT'::"ReconciliationStatus"
    -- Discrepancy: historical stored total differs from newly calculated line items sum
    WHEN c.calc_is_tax_fully_verified AND c.calc_has_valid_quantities AND i."totalAmount" IS NOT NULL AND ABS(c.calc_total_amount - i."totalAmount") > 0.01 THEN 'DISCREPANCY'::"ReconciliationStatus"
    ELSE 'RECONCILED'::"ReconciliationStatus"
  END,
  "reconciliationNotes" = CASE
    WHEN c.total_items = 0 THEN
      CASE
        WHEN i."totalAmount" IS NOT NULL THEN
          'PENDING_AUDIT: Zero-item invoice with historical total requires review. Historical total (' || i."totalAmount"::text || ') preserved.'
        ELSE
          'PENDING_AUDIT: Zero-item invoice requires review. Authoritative tax amount withheld.'
      END
    WHEN c.calc_is_tax_fully_verified AND c.calc_has_valid_quantities AND i."totalAmount" IS NOT NULL AND ABS(c.calc_total_amount - i."totalAmount") > 0.01 THEN
      'DISCREPANCY: Stored total (' || i."totalAmount"::text || ') differs from calculated line items sum (' || c.calc_total_amount::text || '). Historical total strictly preserved.'
    WHEN NOT c.calc_has_valid_quantities AND NOT c.calc_is_tax_fully_verified THEN
      'MULTIPLE_AUDIT_ISSUES: Invalid item quantity/price and missing/unsupported tax rates detected.'
    WHEN NOT c.calc_has_valid_quantities THEN
      'PENDING_AUDIT: Invalid item quantity (<= 0) or negative price detected. Excluded from totals.'
    WHEN NOT c.calc_is_tax_fully_verified THEN
      'PENDING_AUDIT: Line items lack explicit/valid tax metadata. Authoritative tax amount withheld.'
    ELSE NULL
  END
FROM invoice_calculations c
WHERE i."id" = c."invoiceId"
  -- Restrict strictly to pre-migration snapshot cutoff!
  AND i."id" IN (SELECT "invoiceId" FROM "_stage_3b_legacy_invoice_cutoff")
  -- Protect already audited/reconciled invoices on rerun:
  AND (i."reconciliationStatus" IN ('PENDING_AUDIT', 'DISCREPANCY', 'MULTIPLE_AUDIT_ISSUES') OR i."reconciliationStatus" IS NULL);

-- ----------------------------------------------------------------------------
-- 7. COMPLETE MIGRATION MARKER
-- ----------------------------------------------------------------------------

UPDATE "_migration_markers"
SET "status" = 'COMPLETED', "completed_at" = NOW(), "details" = '{"success": true, "version": "3.2.1"}'::jsonb
WHERE "id" = 'stage_3b_persistent_invoice_totals';

COMMIT;
