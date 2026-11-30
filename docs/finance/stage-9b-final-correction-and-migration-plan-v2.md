# STAGE 9B – FINAL CORRECTION AND MIGRATION PLAN (v2.0.0)
## Comprehensive Architectural, Database Integrity & Accounting Policy Specification

**Author**: Senior Backend Architect, Financial Systems Auditor, PostgreSQL Database Architect, Prisma Migration Specialist  
**Project**: Zyoris Finance Portal Backend  
**Stage**: Stage 9B – Corrected General Ledger Foundation Specification & Migration Plan v2  
**Date**: November 30, 2026  
**Status**: **GATE B STRICTLY ON HOLD – DESIGN AND PLANNING SPECIFICATION ONLY**  
**Execution Authorization**: None. No source code, migrations, schemas, or databases will be modified without explicit written user approval.

---

> [!IMPORTANT]
> **SAFETY AND NON-EXECUTION GUARANTEES**  
> 1. **Zero Database Writes**: No DDL or DML statements will be executed against `zyoris_test`, `zyoris_test_stage9b_disposable`, or any database in this step.  
> 2. **Complete Cloud Isolation**: Remote Neon and production databases remain disconnected and isolated.  
> 3. **Migration Checksum Immutability**: The already-applied Stage 9B foundation migration `prisma/migrations/20261130000000_stage_9b_general_ledger_foundation/migration.sql` is **strictly immutable**. Its recorded SHA-256 (`a9150635caed167b516ffe8181a51640045a1290d00d637a61b086abdf9da871`) will be preserved verbatim.  
> 4. **Strict Additive Migration Sequencing**: All corrections and data migrations are packaged in a new, sequential migration file: `prisma/migrations/20261130010000_stage_9b_general_ledger_corrections/migration.sql`.  
> 5. **Source Code Immutability**: No files in `src/`, `prisma/`, or `tests/` are modified until this plan is formally approved.

---

## 1. Accounting Policy Refinements & Existing Data Migration Strategy

### 1.1 Policy Audit & Refined Configuration Principles
In accordance with Chartered Accountant standards, Ind AS 115 / IFRS 15, and the approved Stage 9A v2.2 business decisions (B-01 through B-06), the General Ledger subsystem must **never silently invent or default financial policies**.

#### A. Automated Posting to General Ledger (Source Module Decoupling)
- **Problem in v1**: `autoPostInvoices`, `autoPostPayments`, and `autoPostExpenses` were hardcoded to `DEFAULT true`.
- **Refined Requirement**: **Disabled by default** (`DEFAULT false`).
- **Rationale**: An ERP General Ledger must not automatically ingest commercial records into double-entry ledger journals without explicit administrative authorization. Tenants operate in a reviewed posting queue mode by default until their Finance Administrator explicitly enables automated posting.

#### B. Revenue Recognition Policy (Ind AS 115 / IFRS 15 / ASC 606 - B-01)
- **Problem in v1**: Hardcoded to `DEFAULT 'RECOGNIZE_ON_INVOICE'`.
- **Refined Requirement**: **No silent default**. Column is nullable (`RevenueRecognitionPolicy?`) without a database default.
- **Mandatory Configuration Flag**: Added `isPolicyConfigured: Boolean @default(false)`.
- **Enforcement Rule**: A tenant cannot post revenue journals until a Finance Administrator configures the policy. Valid tenant options:
  1. `RECOGNIZE_ON_FULFILLMENT`: Performance obligation satisfaction / delivery of service (statutory baseline under Ind AS 115 Section 31).
  2. `RECOGNIZE_ON_INVOICE`: Point-of-billing recognition (permitted only for immediate, fully completed spot services).
  3. `PROGRESSIVE_PERCENTAGE`: Percentage-of-completion / milestone amortization for multi-period projects.

#### C. GST on Advances (Indian Statutory Alignment - B-02)
- **Problem in v1**: `gstOnAdvancesEnabled` defaulted to `false` without statutory context.
- **Refined Requirement**: `gstOnAdvancesEnabled: Boolean @default(false)` coupled with mandatory tax profile confirmation (`gstProfileConfirmed: Boolean @default(false)`).
- **Statutory Rationale**: Notification No. 66/2017-CT exempts advances for **goods** from GST at the time of receipt, whereas Section 13(2) of the CGST Act strictly mandates GST liability on advances for **services**. Because Zyoris supports both service retainers and products, the tenant's tax profile must explicitly confirm their statutory treatment before customer advances liability (`2110`) can be booked.

#### D. Maker-Checker Monetary Thresholds (B-05)
- **Refined Requirement**:
  - `requireMakerChecker: Boolean @default(false)` (configurable per tenant).
  - `makerCheckerThreshold: Decimal? @db.Decimal(15, 2)` (nullable).
  - Proposed baseline: **₹ 100,000.00**, requiring explicit finance administrator approval and sign-off during configuration.

---

### 1.2 Safe Data Migration Strategy for Existing Tenants
Altering column defaults (`ALTER TABLE ... ALTER COLUMN ... SET DEFAULT false`) in PostgreSQL **only affects rows inserted in the future**. It does **not** update existing tenant records that inherited unsafe defaults (`autoPost* = true` and `revenueRecognitionPolicy = 'RECOGNIZE_ON_INVOICE'`).

#### Distinguishing Explicit Tenant Choices vs Default Inheritance
To avoid overwriting explicit tenant choices while neutralizing unapproved defaults, the migration inspects the immutable `AuditLog` table:

```mermaid
flowchart TD
    A["Existing GeneralLedgerSetting Record"] --> B{"AuditLog exists for action IN ('UPDATE_GL_SETTINGS', 'CONFIG_ACCOUNTING_POLICY')?"}
    B -- Yes --> C["Explicit Tenant Choice: Set isPolicyConfigured = true; Preserve existing autoPost and policy values"]
    B -- No --> D["Inherited Default: Set isPolicyConfigured = false; Reset autoPost* = false; Set revenueRecognitionPolicy = NULL"]
    D --> E["Tenant Finance Admin must explicitly configure policies in UI before posting journals"]
```

#### SQL Data Migration Implementation:
```sql
-- Step 1: Add new configuration columns
ALTER TABLE "GeneralLedgerSetting"
    ADD COLUMN "isPolicyConfigured" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "gstProfileConfirmed" BOOLEAN NOT NULL DEFAULT false;

-- Step 2: Alter column defaults for all future tenant rows
ALTER TABLE "GeneralLedgerSetting"
    ALTER COLUMN "autoPostInvoices" SET DEFAULT false,
    ALTER COLUMN "autoPostPayments" SET DEFAULT false,
    ALTER COLUMN "autoPostExpenses" SET DEFAULT false,
    ALTER COLUMN "revenueRecognitionPolicy" DROP DEFAULT,
    ALTER COLUMN "revenueRecognitionPolicy" DROP NOT NULL;

-- Step 3: Neutralize unapproved defaults for tenants without audited explicit configuration
UPDATE "GeneralLedgerSetting" gls
SET 
    "isPolicyConfigured" = false,
    "autoPostInvoices" = false,
    "autoPostPayments" = false,
    "autoPostExpenses" = false,
    "revenueRecognitionPolicy" = NULL
WHERE NOT EXISTS (
    SELECT 1 FROM "AuditLog" al 
    WHERE al."organizationId" = gls."organizationId" 
      AND al."action" IN ('UPDATE_GL_SETTINGS', 'CONFIG_ACCOUNTING_POLICY')
);

-- Step 4: Mark tenants with verified explicit configuration as configured
UPDATE "GeneralLedgerSetting" gls
SET "isPolicyConfigured" = true
WHERE EXISTS (
    SELECT 1 FROM "AuditLog" al 
    WHERE al."organizationId" = gls."organizationId" 
      AND al."action" IN ('UPDATE_GL_SETTINGS', 'CONFIG_ACCOUNTING_POLICY')
);
```

---

## 2. Fiscal Year Lifecycle Architecture & Data Preservation Strategy

### 2.1 Multi-State ERP Lifecycle
A simple `isClosed: Boolean` cannot represent the statutory audit lifecycle. The lifecycle is upgraded to a 5-state state machine:

```mermaid
stateDiagram-v2
    [*] --> PLANNING : Fiscal Year Created in Advance
    PLANNING --> OPEN : Start Date Reached / Activated
    OPEN --> ADJUSTING : Operational Periods 1-12 Closed
    ADJUSTING --> CLOSED : Period 13 Closed & Year-End Adjustments Posted
    CLOSED --> LOCKED : Statutory Audit Sign-off (Permanent & Terminal)
    CLOSED --> ADJUSTING : Executive Reopen for Audit Findings (Pre-Lock Only)
```

#### Lifecycle State Definitions:
1. `PLANNING`: Future fiscal year created during budgeting. Operational journal postings strictly prohibited.
2. `OPEN`: Active operational state. Normal business transactions permitted in open operational periods (1..12).
3. `ADJUSTING`: Operational periods 1 through 12 are closed. General operational billing is blocked. **Adjustment Period 13 is open** for tax adjustments, depreciation true-ups, bad debt write-offs, and accrual corrections.
4. `CLOSED`: Period 13 is closed. Nominal accounts zeroed into Retained Earnings (`3100`). Defer closing journal calculations to Stage 9C.
5. `LOCKED`: Statutory audited state. **Permanently immutable**. Prohibited from modification, reopening, or deletion at both database and service layers.

---

### 2.2 Fiscal Year Data Preservation Strategy (Expand-and-Contract)
Dropping `isClosed` immediately would destroy existing data and break backward compatibility with services or consumers that expect `isClosed`. We implement an **Expand-and-Contract** phased rollout:

#### Phase 1: Expand
1. Create `FiscalYearStatus` enum: `('PLANNING', 'OPEN', 'ADJUSTING', 'CLOSED', 'LOCKED')`.
2. Add `status "FiscalYearStatus"` column to `FiscalYear` (initially nullable).
3. Add audit columns: `closedAt TIMESTAMP(3)`, `closedById TEXT`, `lockedAt TIMESTAMP(3)`, `lockedById TEXT`.
4. **Data Backfill**: Backfill `status` from existing `isClosed` values:
   ```sql
   UPDATE "FiscalYear"
   SET "status" = CASE 
       WHEN "isClosed" = true THEN 'CLOSED'::"FiscalYearStatus"
       ELSE 'OPEN'::"FiscalYearStatus"
   END;
   ```
5. Enforce NOT NULL: `ALTER TABLE "FiscalYear" ALTER COLUMN "status" SET NOT NULL; ALTER TABLE "FiscalYear" ALTER COLUMN "status" SET DEFAULT 'OPEN';`
6. Backfill `closedAt` for existing closed records:
   ```sql
   UPDATE "FiscalYear"
   SET "closedAt" = "updatedAt"
   WHERE "status" = 'CLOSED' AND "closedAt" IS NULL;
   ```
7. **Retain `isClosed`**: Keep `isClosed BOOLEAN NOT NULL DEFAULT false` in the database schema.

#### Phase 2: Synchronization Trigger
A PostgreSQL trigger keeps `isClosed` and `status` bidirectionally synchronized during the transition:
```sql
CREATE OR REPLACE FUNCTION sync_fiscal_year_is_closed()
RETURNS TRIGGER AS $$
BEGIN
    -- Synchronize isClosed from status
    NEW."isClosed" := (NEW."status" IN ('CLOSED', 'LOCKED'));
    
    -- If a legacy service updates isClosed directly:
    IF TG_OP = 'UPDATE' AND OLD."isClosed" IS DISTINCT FROM NEW."isClosed" THEN
        IF NEW."isClosed" = true AND NEW."status" NOT IN ('CLOSED', 'LOCKED') THEN
            NEW."status" := 'CLOSED';
            IF NEW."closedAt" IS NULL THEN
                NEW."closedAt" := CURRENT_TIMESTAMP;
            END IF;
        ELSIF NEW."isClosed" = false AND NEW."status" = 'CLOSED' THEN
            NEW."status" := 'ADJUSTING';
            NEW."closedAt" := NULL;
            NEW."closedById" := NULL;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_sync_fiscal_year_is_closed"
BEFORE INSERT OR UPDATE ON "FiscalYear"
FOR EACH ROW
EXECUTE FUNCTION sync_fiscal_year_is_closed();
```

#### Phase 3: Contract (Deferred to Stage 9D / Stage 10)
Once all backend services, API controllers, and client frontends are updated to consume `status`, a separately approved future migration will drop column `isClosed` and the synchronization trigger.

---

### 2.3 State Transitions & Immutability Enforcement
Database-level immutability is strictly enforced via PostgreSQL trigger, separating database guarantees from application authorization:

```sql
CREATE OR REPLACE FUNCTION enforce_fiscal_year_lifecycle()
RETURNS TRIGGER AS $$
BEGIN
    -- Prohibit deletion of CLOSED or LOCKED Fiscal Years
    IF TG_OP = 'DELETE' THEN
        IF OLD."status" IN ('CLOSED', 'LOCKED') THEN
            RAISE EXCEPTION 'Cannot delete FiscalYear % with status %', OLD."id", OLD."status"
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN OLD;
    END IF;

    -- Prohibit modifications to LOCKED Fiscal Years
    IF TG_OP = 'UPDATE' THEN
        IF OLD."status" = 'LOCKED' THEN
            RAISE EXCEPTION 'FiscalYear % is LOCKED and permanently immutable. No updates permitted.', OLD."id"
                USING ERRCODE = 'check_violation';
        END IF;

        -- If status is not changing, allow regular updates
        IF OLD."status" = NEW."status" THEN
            RETURN NEW;
        END IF;

        -- Enforce state transition whitelist
        IF NOT (
            (OLD."status" = 'PLANNING'  AND NEW."status" = 'OPEN') OR
            (OLD."status" = 'OPEN'      AND NEW."status" = 'ADJUSTING') OR
            (OLD."status" = 'ADJUSTING' AND NEW."status" = 'CLOSED') OR
            (OLD."status" = 'CLOSED'    AND NEW."status" = 'ADJUSTING') OR
            (OLD."status" = 'CLOSED'    AND NEW."status" = 'LOCKED')
        ) THEN
            RAISE EXCEPTION 'Invalid FiscalYear state transition from % to %', OLD."status", NEW."status"
                USING ERRCODE = 'check_violation';
        END IF;

        -- Attribution validation
        IF NEW."status" = 'CLOSED' AND NEW."closedAt" IS NULL THEN
            NEW."closedAt" := CURRENT_TIMESTAMP;
        END IF;

        IF NEW."status" = 'LOCKED' AND NEW."lockedAt" IS NULL THEN
            NEW."lockedAt" := CURRENT_TIMESTAMP;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_fiscal_year_lifecycle_enforcement"
BEFORE UPDATE OR DELETE ON "FiscalYear"
FOR EACH ROW
EXECUTE FUNCTION enforce_fiscal_year_lifecycle();
```

---

## 3. Tenant Actor Composite Foreign Keys & Multi-Tenant Isolation

### 3.1 Composite Foreign Key Architecture & `ON UPDATE RESTRICT`
In multi-tenant financial architecture, an actor performing high-privilege operations (such as closing an accounting period or locking a fiscal year) must belong to the same organization as the ledger entity.

`OrganizationMembership` contains a composite unique constraint on `[organizationId, userId]`. We leverage this to establish composite foreign keys in PostgreSQL 16:

> [!WARNING]
> **CORRECTION: `ON UPDATE RESTRICT` vs `ON UPDATE CASCADE`**  
> In v1, the composite foreign key used `ON UPDATE CASCADE`. In a multi-tenant system, `organizationId` is strictly immutable. If `organizationId` were ever updated in `OrganizationMembership`, cascading that update to `FiscalYear` or `AccountingPeriod` would re-scope financial records to a different tenant!  
> We enforce **`ON UPDATE RESTRICT`** to guarantee that an actor membership update can never re-scope accounting records.

```sql
-- Foreign keys for FiscalYear actors
ALTER TABLE "FiscalYear" 
    ADD CONSTRAINT "FiscalYear_organizationId_closedById_fkey" 
    FOREIGN KEY ("organizationId", "closedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("closedById") 
    ON UPDATE RESTRICT;

ALTER TABLE "FiscalYear" 
    ADD CONSTRAINT "FiscalYear_organizationId_lockedById_fkey" 
    FOREIGN KEY ("organizationId", "lockedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("lockedById") 
    ON UPDATE RESTRICT;

-- Drop legacy User foreign keys on AccountingPeriod
ALTER TABLE "AccountingPeriod" DROP CONSTRAINT IF EXISTS "AccountingPeriod_closedById_fkey";
ALTER TABLE "AccountingPeriod" DROP CONSTRAINT IF EXISTS "AccountingPeriod_lockedById_fkey";

-- Foreign keys for AccountingPeriod actors
ALTER TABLE "AccountingPeriod" 
    ADD CONSTRAINT "AccountingPeriod_organizationId_closedById_fkey" 
    FOREIGN KEY ("organizationId", "closedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("closedById") 
    ON UPDATE RESTRICT;

ALTER TABLE "AccountingPeriod" 
    ADD CONSTRAINT "AccountingPeriod_organizationId_lockedById_fkey" 
    FOREIGN KEY ("organizationId", "lockedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("lockedById") 
    ON UPDATE RESTRICT;
```

### 3.2 Soft Deletion & Audit Trail Preservation
- **Soft Deletion (`isActive = false`)**: When an employee leaves the organization, their `OrganizationMembership` is marked `isActive = false`. Because the row is not deleted, the composite foreign key remains intact, preserving historical audit attribution (`closedById`, `lockedById`).
- **Physical Membership Purge**: If an `OrganizationMembership` record is physically deleted (e.g. GDPR data erasure request), PostgreSQL 16's column-specific `ON DELETE SET NULL ("closedById")` nulls **only** the actor column while leaving `organizationId` intact.
- **Service-Level Defense**: Prior to closing or locking, services verify `membership.isActive === true` and validate granular RBAC permissions (`ledger.periods.close`, `ledger.periods.lock`).

---

## 4. Date Type Consistency & Inclusive Range Math

### 4.1 Pure `DATE` / Date-Only Semantics
In `prisma/schema.prisma` and PostgreSQL, fiscal dates are defined as:
- `FiscalYear`: `startDate DateTime @db.Date`, `endDate DateTime @db.Date`
- `AccountingPeriod`: `startDate DateTime @db.Date`, `endDate DateTime @db.Date`

In PostgreSQL, the `DATE` type stores **only** the calendar date (`YYYY-MM-DD`). It contains no time component, no milliseconds, and no timezone offset.

> [!CAUTION]
> **ELIMINATION OF `23:59:59.999Z` ARTIFACTS**  
> Expecting or formatting `23:59:59.999Z` on pure `DATE` columns creates severe timezone and boundary defects. If an application parses `2028-02-29T23:59:59.999Z` in a local timezone (e.g. UTC+5:30 IST), the date shifts to `2028-03-01 05:29:59.999`, violating period boundaries!  
> **Rule**: All fiscal dates across API payloads, database columns, and test expectations use pure date semantics (`YYYY-MM-DD`). In JavaScript/TypeScript, dates are instantiated as UTC midnight (`new Date('2026-04-01T00:00:00.000Z')`) or manipulated as ISO date strings.

### 4.2 Inclusive Range Math & Leap Years
PostgreSQL's `daterange(startDate, endDate, '[]')` uses an inclusive-inclusive bound:
- **FY 2026-27**: `['2026-04-01', '2027-03-31']`
- **Leap Year FY 2027-28**: February 2028 has 29 days. Period 11 runs from `'2028-02-01'` to `'2028-02-29'`.
- **Non-Leap Year FY 2026-27**: February 2027 has 28 days. Period 11 runs from `'2027-02-01'` to `'2027-02-28'`.

---

## 5. Exclusion Constraints & Trigger Concurrency Protection

### 5.1 Btree_GiST Partial Exclusion Constraints
Application-level date overlap checks under PostgreSQL's default `READ COMMITTED` isolation level are vulnerable to race conditions: two concurrent transactions can both read zero overlapping rows and both insert overlapping periods.

We solve this using PostgreSQL **Exclusion Constraints** backed by `btree_gist`:

```sql
-- FiscalYear Exclusion Constraint (No overlapping FYs per tenant)
ALTER TABLE "FiscalYear" 
    ADD CONSTRAINT "FiscalYear_no_overlap_excl" 
    EXCLUDE USING gist (
        "organizationId" WITH =,
        daterange("startDate", "endDate", '[]') WITH &&
    );

-- AccountingPeriod Partial Exclusion Constraint (Regular periods cannot overlap)
ALTER TABLE "AccountingPeriod" 
    ADD CONSTRAINT "AccountingPeriod_regular_no_overlap_excl" 
    EXCLUDE USING gist (
        "organizationId" WITH =,
        daterange("startDate", "endDate", '[]') WITH &&
    ) WHERE ("isAdjustment" = false);

-- Adjustment Period 13 Partial Unique Index (Exactly one Period 13 per FY per tenant)
CREATE UNIQUE INDEX "AccountingPeriod_org_fy_single_adjustment_idx" 
    ON "AccountingPeriod" ("organizationId", "fiscalYearId") 
    WHERE ("isAdjustment" = true);
```

---

### 5.2 Trigger Concurrency Hardening
To prevent concurrency race conditions between `FiscalYear` updates and `AccountingPeriod` inserts:

1. **Child Trigger (`AccountingPeriod`)**: Locks the parent `FiscalYear` row using `FOR SHARE` to prevent concurrent boundary modifications during period insertion.
2. **Parent Trigger (`FiscalYear`)**: Locks all child periods using `FOR SHARE` and prevents fiscal year boundaries from shrinking if existing periods would be orphaned.

```sql
-- 1. Strengthened AccountingPeriod Containment Trigger
CREATE OR REPLACE FUNCTION check_accounting_period_within_fy()
RETURNS TRIGGER AS $$
DECLARE
    fy_row RECORD;
BEGIN
    -- Lock parent FiscalYear row to prevent concurrent boundary modification races
    SELECT "startDate", "endDate", "organizationId", "status"
    INTO fy_row
    FROM "FiscalYear"
    WHERE "id" = NEW."fiscalYearId"
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FiscalYear % does not exist', NEW."fiscalYearId"
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    -- Validate same-tenant ownership
    IF fy_row."organizationId" <> NEW."organizationId" THEN
        RAISE EXCEPTION 'Tenant mismatch: AccountingPeriod organization % does not match FiscalYear organization %',
            NEW."organizationId", fy_row."organizationId"
            USING ERRCODE = 'check_violation';
    END IF;

    -- Block period creation in LOCKED or CLOSED fiscal years
    IF fy_row."status" = 'LOCKED' THEN
        RAISE EXCEPTION 'Cannot add or modify AccountingPeriod in a LOCKED FiscalYear %', NEW."fiscalYearId"
            USING ERRCODE = 'check_violation';
    END IF;

    -- Validate date boundary containment
    IF NEW."startDate" < fy_row."startDate" OR NEW."endDate" > fy_row."endDate" THEN
        RAISE EXCEPTION 'AccountingPeriod dates (% to %) fall outside FiscalYear boundaries (% to %)',
            NEW."startDate", NEW."endDate", fy_row."startDate", fy_row."endDate"
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_accounting_period_within_fy"
BEFORE INSERT OR UPDATE OF "startDate", "endDate", "fiscalYearId", "organizationId"
ON "AccountingPeriod"
FOR EACH ROW
EXECUTE FUNCTION check_accounting_period_within_fy();

-- 2. Companion FiscalYear Boundary-Shrinking Prevention Trigger
CREATE OR REPLACE FUNCTION prevent_fiscal_year_period_orphan()
RETURNS TRIGGER AS $$
BEGIN
    -- Only check if dates are being modified
    IF OLD."startDate" IS DISTINCT FROM NEW."startDate" OR OLD."endDate" IS DISTINCT FROM NEW."endDate" THEN
        -- Lock existing child periods to prevent concurrent insertions
        PERFORM 1 FROM "AccountingPeriod" 
        WHERE "fiscalYearId" = NEW."id" 
        FOR SHARE;

        -- Check if any existing child period falls outside the new boundaries
        IF EXISTS (
            SELECT 1 FROM "AccountingPeriod"
            WHERE "fiscalYearId" = NEW."id"
              AND ("startDate" < NEW."startDate" OR "endDate" > NEW."endDate")
        ) THEN
            RAISE EXCEPTION 'Cannot resize FiscalYear boundaries (% to %): existing AccountingPeriods fall outside the proposed range',
                NEW."startDate", NEW."endDate"
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_fiscal_year_prevent_period_orphan"
BEFORE UPDATE OF "startDate", "endDate"
ON "FiscalYear"
FOR EACH ROW
EXECUTE FUNCTION prevent_fiscal_year_period_orphan();
```

---

## 6. Comprehensive Constraint Matrix

The General Ledger foundation implements **27 database integrity constraints** classified into five architectural tiers:

| Table | Constraint Name | Tier | Enforced Invariant |
|---|---|:---:|---|
| `FiscalYear` | `FiscalYear_dates_check` | **CHECK (1/15)** | `"startDate" < "endDate"` |
| `FiscalYear` | `FiscalYear_name_check` | **CHECK (2/15)** | `length(trim("name")) > 0` |
| `FiscalYear` | `FiscalYear_status_check` | **CHECK (3/15)** | `"status" IN ('PLANNING', 'OPEN', 'ADJUSTING', 'CLOSED', 'LOCKED')` |
| `FiscalYear` | `FiscalYear_audit_check` | **CHECK (4/15)** | `("status" <> 'CLOSED' OR "closedAt" IS NOT NULL) AND ("status" <> 'LOCKED' OR "lockedAt" IS NOT NULL)` |
| `AccountingPeriod` | `AccountingPeriod_dates_check` | **CHECK (5/15)** | `"startDate" <= "endDate"` |
| `AccountingPeriod` | `AccountingPeriod_name_check` | **CHECK (6/15)** | `length(trim("name")) > 0` |
| `AccountingPeriod` | `AccountingPeriod_periodNum_check` | **CHECK (7/15)** | `("isAdjustment" = false AND "periodNumber" BETWEEN 1 AND 12) OR ("isAdjustment" = true AND "periodNumber" = 13)` |
| `AccountingPeriod` | `AccountingPeriod_status_check` | **CHECK (8/15)** | `"status" IN ('OPEN', 'CLOSED', 'LOCKED')` |
| `AccountingPeriod` | `AccountingPeriod_audit_check` | **CHECK (9/15)** | `("status" <> 'CLOSED' OR "closedAt" IS NOT NULL) AND ("status" <> 'LOCKED' OR "lockedAt" IS NOT NULL)` |
| `GeneralLedgerSetting` | `GLSetting_startMonth_check` | **CHECK (10/15)** | `"fiscalYearStartMonth" BETWEEN 1 AND 12` |
| `GeneralLedgerSetting` | `GLSetting_currency_check` | **CHECK (11/15)** | `length("baseCurrency") = 3 AND "baseCurrency" = upper("baseCurrency")` |
| `GeneralLedgerSetting` | `GLSetting_threshold_check` | **CHECK (12/15)** | `"makerCheckerThreshold" IS NULL OR "makerCheckerThreshold" >= 0` |
| `GeneralLedgerSetting` | `GLSetting_policy_configured_check` | **CHECK (13/15)** | `("isPolicyConfigured" = false AND "revenueRecognitionPolicy" IS NULL) OR ("isPolicyConfigured" = true AND "revenueRecognitionPolicy" IS NOT NULL)` |
| `Account` | `Account_code_check` | **CHECK (14/15)** | `length(trim("accountCode")) > 0` |
| `Account` | `Account_name_check` | **CHECK (15/15)** | `length(trim("accountName")) > 0` |
| `FiscalYear` | `FiscalYear_no_overlap_excl` | **EXCLUSION (1/2)** | `EXCLUDE USING gist ("organizationId" WITH =, daterange("startDate", "endDate", '[]') WITH &&)` |
| `AccountingPeriod` | `AccountingPeriod_regular_no_overlap_excl` | **EXCLUSION (2/2)** | `EXCLUDE USING gist ("organizationId" WITH =, daterange("startDate", "endDate", '[]') WITH &&) WHERE ("isAdjustment" = false)` |
| `AccountingPeriod` | `AccountingPeriod_org_fy_single_adjustment_idx` | **PARTIAL UNIQUE (1/1)** | `UNIQUE ("organizationId", "fiscalYearId") WHERE ("isAdjustment" = true)` |
| `AccountingPeriod` | `trg_accounting_period_within_fy` | **TRIGGER (1/4)** | Row lock FY `FOR SHARE`; validates date boundaries, tenant match, non-locked status |
| `FiscalYear` | `trg_fiscal_year_prevent_period_orphan` | **TRIGGER (2/4)** | Row lock periods `FOR SHARE`; prevents FY boundary shrinking if periods become orphaned |
| `FiscalYear` | `trg_fiscal_year_lifecycle_enforcement` | **TRIGGER (3/4)** | Enforces state transition whitelist; prevents deletion/modification of `LOCKED` records |
| `FiscalYear` | `trg_sync_fiscal_year_is_closed` | **TRIGGER (4/4)** | Expand-and-contract synchronization between `status` and legacy `isClosed` |
| `FiscalYear` | `FiscalYear_organizationId_closedById_fkey` | **COMPOSITE FK (1/5)** | `("organizationId", "closedById") -> OrganizationMembership("organizationId", "userId") ON DELETE SET NULL ("closedById") ON UPDATE RESTRICT` |
| `FiscalYear` | `FiscalYear_organizationId_lockedById_fkey` | **COMPOSITE FK (2/5)** | `("organizationId", "lockedById") -> OrganizationMembership("organizationId", "userId") ON DELETE SET NULL ("lockedById") ON UPDATE RESTRICT` |
| `AccountingPeriod` | `AccountingPeriod_organizationId_closedById_fkey` | **COMPOSITE FK (3/5)** | `("organizationId", "closedById") -> OrganizationMembership("organizationId", "userId") ON DELETE SET NULL ("closedById") ON UPDATE RESTRICT` |
| `AccountingPeriod` | `AccountingPeriod_organizationId_lockedById_fkey` | **COMPOSITE FK (4/5)** | `("organizationId", "lockedById") -> OrganizationMembership("organizationId", "userId") ON DELETE SET NULL ("lockedById") ON UPDATE RESTRICT` |
| `Account` | `Account_organizationId_parentAccountId_fkey` | **COMPOSITE FK (5/5)** | `("organizationId", "parentAccountId") -> Account("organizationId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT` |

---

## 7. Corrected Prisma Schema Proposal

The proposed `prisma/schema.prisma` updates incorporate all required models, enums, relations, and indexes:

```prisma
enum FiscalYearStatus {
  PLANNING
  OPEN
  ADJUSTING
  CLOSED
  LOCKED
}

enum AccountingPeriodStatus {
  OPEN
  CLOSED
  LOCKED
}

enum AccountType {
  ASSET
  LIABILITY
  EQUITY
  REVENUE
  EXPENSE
}

enum NormalBalance {
  DEBIT
  CREDIT
}

enum RevenueRecognitionPolicy {
  RECOGNIZE_ON_INVOICE
  RECOGNIZE_ON_FULFILLMENT
  PROGRESSIVE_PERCENTAGE
}

model Account {
  id              String        @id @default(cuid())
  organizationId  String
  organization    Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  accountCode     String
  accountName     String
  accountType     AccountType
  accountSubType  String
  
  parentAccountId String?
  parentAccount   Account?      @relation("AccountHierarchy", fields: [organizationId, parentAccountId], references: [organizationId, id], onDelete: Restrict)
  childAccounts   Account[]     @relation("AccountHierarchy")

  normalBalance   NormalBalance
  description     String?
  
  isSystemAccount Boolean       @default(false)
  isActive        Boolean       @default(true)

  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt

  @@unique([organizationId, id])
  @@unique([organizationId, accountCode])
  @@index([organizationId, accountType])
  @@index([organizationId, isActive])
  @@index([parentAccountId])
}

model FiscalYear {
  id              String                  @id @default(cuid())
  organizationId  String
  organization    Organization            @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  name            String
  startDate       DateTime                @db.Date
  endDate         DateTime                @db.Date
  status          FiscalYearStatus        @default(OPEN)
  
  // Retained temporarily for backward compatibility (Expand-and-Contract)
  isClosed        Boolean                 @default(false)

  closedAt        DateTime?
  closedById      String?
  closedBy        OrganizationMembership? @relation("FiscalYearClosedBy", fields: [organizationId, closedById], references: [organizationId, userId], onDelete: SetNull, onUpdate: Restrict)

  lockedAt        DateTime?
  lockedById      String?
  lockedBy        OrganizationMembership? @relation("FiscalYearLockedBy", fields: [organizationId, lockedById], references: [organizationId, userId], onDelete: SetNull, onUpdate: Restrict)

  periods         AccountingPeriod[]

  createdAt       DateTime                @default(now())
  updatedAt       DateTime                @updatedAt

  @@unique([organizationId, id])
  @@unique([organizationId, name])
  @@index([organizationId, startDate, endDate])
  @@index([organizationId, status])
}

model AccountingPeriod {
  id              String                  @id @default(cuid())
  organizationId  String
  organization    Organization            @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  fiscalYearId    String
  fiscalYear      FiscalYear              @relation(fields: [organizationId, fiscalYearId], references: [organizationId, id], onDelete: Cascade)

  periodNumber    Int
  name            String
  startDate       DateTime                @db.Date
  endDate         DateTime                @db.Date
  status          AccountingPeriodStatus  @default(OPEN)
  isAdjustment    Boolean                 @default(false)

  closedAt        DateTime?
  closedById      String?
  closedBy        OrganizationMembership? @relation("PeriodClosedBy", fields: [organizationId, closedById], references: [organizationId, userId], onDelete: SetNull, onUpdate: Restrict)

  lockedAt        DateTime?
  lockedById      String?
  lockedBy        OrganizationMembership? @relation("PeriodLockedBy", fields: [organizationId, lockedById], references: [organizationId, userId], onDelete: SetNull, onUpdate: Restrict)

  createdAt       DateTime                @default(now())
  updatedAt       DateTime                @updatedAt

  @@unique([organizationId, id])
  @@unique([organizationId, fiscalYearId, periodNumber])
  @@index([organizationId, status])
  @@index([organizationId, startDate, endDate])
  @@index([organizationId, isAdjustment])
}

model GeneralLedgerSetting {
  id                       String                    @id @default(cuid())
  organizationId           String                    @unique
  organization             Organization              @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  baseCurrency             String                    @default("INR")
  fiscalYearStartMonth     Int                       @default(4)
  revenueRecognitionPolicy RevenueRecognitionPolicy?
  isPolicyConfigured       Boolean                   @default(false)
  gstProfileConfirmed      Boolean                   @default(false)
  gstOnAdvancesEnabled     Boolean                   @default(false)
  
  autoPostInvoices         Boolean                   @default(false)
  autoPostPayments         Boolean                   @default(false)
  autoPostExpenses         Boolean                   @default(false)

  requireMakerChecker      Boolean                   @default(false)
  makerCheckerThreshold    Decimal?                  @db.Decimal(15, 2)

  createdAt                DateTime                  @default(now())
  updatedAt                DateTime                  @updatedAt
}

// In model OrganizationMembership, add reverse relations:
// fiscalYearsClosed      FiscalYear[]       @relation("FiscalYearClosedBy")
// fiscalYearsLocked      FiscalYear[]       @relation("FiscalYearLockedBy")
// accountingPeriodsClosed AccountingPeriod[] @relation("PeriodClosedBy")
// accountingPeriodsLocked AccountingPeriod[] @relation("PeriodLockedBy")
```

---

## 8. Complete Revised Sequential SQL Migration

File: `prisma/migrations/20261130010000_stage_9b_general_ledger_corrections/migration.sql`

```sql
-- Migration: 20261130010000_stage_9b_general_ledger_corrections
-- Author: Senior Backend Architect & Database Specialist
-- Description: Stage 9B General Ledger Corrections (Lifecycle, Constraints, Concurrency, Actor FKs, Accounting Policies)

BEGIN;

-- ============================================================================
-- 1. EXTENSIONS (Safe Privilege Handling)
-- ============================================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'btree_gist') THEN
        BEGIN
            CREATE EXTENSION btree_gist;
        EXCEPTION WHEN insufficient_privilege THEN
            RAISE NOTICE 'Extension btree_gist must be provisioned by superuser / DB admin.';
        END;
    END IF;
END $$;

-- ============================================================================
-- 2. ENUMS
-- ============================================================================
CREATE TYPE "FiscalYearStatus" AS ENUM ('PLANNING', 'OPEN', 'ADJUSTING', 'CLOSED', 'LOCKED');

-- ============================================================================
-- 3. FISCAL YEAR EXPAND-AND-CONTRACT & ATTRIBUTION
-- ============================================================================
-- Add new status and attribution columns
ALTER TABLE "FiscalYear" 
    ADD COLUMN "status" "FiscalYearStatus",
    ADD COLUMN "closedAt" TIMESTAMP(3),
    ADD COLUMN "closedById" TEXT,
    ADD COLUMN "lockedAt" TIMESTAMP(3),
    ADD COLUMN "lockedById" TEXT;

-- Backfill status from existing isClosed values (Preserves existing CLOSED records!)
UPDATE "FiscalYear"
SET "status" = CASE 
    WHEN "isClosed" = true THEN 'CLOSED'::"FiscalYearStatus"
    ELSE 'OPEN'::"FiscalYearStatus"
END;

-- Enforce NOT NULL and default
ALTER TABLE "FiscalYear" 
    ALTER COLUMN "status" SET NOT NULL,
    ALTER COLUMN "status" SET DEFAULT 'OPEN';

-- Backfill closedAt for existing closed fiscal years
UPDATE "FiscalYear"
SET "closedAt" = "updatedAt"
WHERE "status" = 'CLOSED' AND "closedAt" IS NULL;

-- Retain isClosed column for backward compatibility!
-- Create index on status
CREATE INDEX "FiscalYear_organizationId_status_idx" ON "FiscalYear"("organizationId", "status");

-- ============================================================================
-- 4. ACCOUNTING PERIOD ADJUSTMENT SUPPORT
-- ============================================================================
ALTER TABLE "AccountingPeriod"
    ADD COLUMN "isAdjustment" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "AccountingPeriod_organizationId_isAdjustment_idx" ON "AccountingPeriod"("organizationId", "isAdjustment");

-- ============================================================================
-- 5. GENERAL LEDGER SETTINGS (Safe Defaults & Data Migration)
-- ============================================================================
-- Add configuration flags
ALTER TABLE "GeneralLedgerSetting"
    ADD COLUMN "isPolicyConfigured" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "gstProfileConfirmed" BOOLEAN NOT NULL DEFAULT false;

-- Alter column defaults for future rows
ALTER TABLE "GeneralLedgerSetting"
    ALTER COLUMN "autoPostInvoices" SET DEFAULT false,
    ALTER COLUMN "autoPostPayments" SET DEFAULT false,
    ALTER COLUMN "autoPostExpenses" SET DEFAULT false,
    ALTER COLUMN "revenueRecognitionPolicy" DROP DEFAULT,
    ALTER COLUMN "revenueRecognitionPolicy" DROP NOT NULL;

-- Safe data migration: Neutralize unapproved defaults for tenants without explicit audited configuration
UPDATE "GeneralLedgerSetting" gls
SET 
    "isPolicyConfigured" = false,
    "autoPostInvoices" = false,
    "autoPostPayments" = false,
    "autoPostExpenses" = false,
    "revenueRecognitionPolicy" = NULL
WHERE NOT EXISTS (
    SELECT 1 FROM "AuditLog" al 
    WHERE al."organizationId" = gls."organizationId" 
      AND al."action" IN ('UPDATE_GL_SETTINGS', 'CONFIG_ACCOUNTING_POLICY')
);

-- Mark tenants with verified explicit configuration
UPDATE "GeneralLedgerSetting" gls
SET "isPolicyConfigured" = true
WHERE EXISTS (
    SELECT 1 FROM "AuditLog" al 
    WHERE al."organizationId" = gls."organizationId" 
      AND al."action" IN ('UPDATE_GL_SETTINGS', 'CONFIG_ACCOUNTING_POLICY')
);

-- ============================================================================
-- 6. TENANT-SCORED ACTOR FOREIGN KEYS (ON UPDATE RESTRICT)
-- ============================================================================
-- FiscalYear Actor Foreign Keys
ALTER TABLE "FiscalYear" 
    ADD CONSTRAINT "FiscalYear_organizationId_closedById_fkey" 
    FOREIGN KEY ("organizationId", "closedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("closedById") 
    ON UPDATE RESTRICT;

ALTER TABLE "FiscalYear" 
    ADD CONSTRAINT "FiscalYear_organizationId_lockedById_fkey" 
    FOREIGN KEY ("organizationId", "lockedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("lockedById") 
    ON UPDATE RESTRICT;

-- Drop legacy User foreign keys on AccountingPeriod
ALTER TABLE "AccountingPeriod" DROP CONSTRAINT IF EXISTS "AccountingPeriod_closedById_fkey";
ALTER TABLE "AccountingPeriod" DROP CONSTRAINT IF EXISTS "AccountingPeriod_lockedById_fkey";

-- AccountingPeriod Actor Foreign Keys
ALTER TABLE "AccountingPeriod" 
    ADD CONSTRAINT "AccountingPeriod_organizationId_closedById_fkey" 
    FOREIGN KEY ("organizationId", "closedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("closedById") 
    ON UPDATE RESTRICT;

ALTER TABLE "AccountingPeriod" 
    ADD CONSTRAINT "AccountingPeriod_organizationId_lockedById_fkey" 
    FOREIGN KEY ("organizationId", "lockedById") 
    REFERENCES "OrganizationMembership"("organizationId", "userId") 
    ON DELETE SET NULL ("lockedById") 
    ON UPDATE RESTRICT;

-- ============================================================================
-- 7. EXCLUSION CONSTRAINTS & PARTIAL UNIQUE INDEXES
-- ============================================================================
-- FiscalYear: No overlapping date ranges per tenant
ALTER TABLE "FiscalYear" 
    ADD CONSTRAINT "FiscalYear_no_overlap_excl" 
    EXCLUDE USING gist (
        "organizationId" WITH =,
        daterange("startDate", "endDate", '[]') WITH &&
    );

-- AccountingPeriod: Regular periods cannot overlap per tenant
ALTER TABLE "AccountingPeriod" 
    ADD CONSTRAINT "AccountingPeriod_regular_no_overlap_excl" 
    EXCLUDE USING gist (
        "organizationId" WITH =,
        daterange("startDate", "endDate", '[]') WITH &&
    ) WHERE ("isAdjustment" = false);

-- AccountingPeriod: Exactly one Adjustment Period 13 per Fiscal Year per tenant
CREATE UNIQUE INDEX "AccountingPeriod_org_fy_single_adjustment_idx" 
    ON "AccountingPeriod" ("organizationId", "fiscalYearId") 
    WHERE ("isAdjustment" = true);

-- ============================================================================
-- 8. CHECK CONSTRAINTS (Reconciled & Comprehensive)
-- ============================================================================
-- FiscalYear Checks
ALTER TABLE "FiscalYear"
    ADD CONSTRAINT "FiscalYear_dates_check" CHECK ("startDate" < "endDate"),
    ADD CONSTRAINT "FiscalYear_name_check" CHECK (length(trim("name")) > 0),
    ADD CONSTRAINT "FiscalYear_status_check" CHECK ("status" IN ('PLANNING', 'OPEN', 'ADJUSTING', 'CLOSED', 'LOCKED')),
    ADD CONSTRAINT "FiscalYear_audit_check" CHECK (
        ("status" <> 'CLOSED' OR "closedAt" IS NOT NULL) AND 
        ("status" <> 'LOCKED' OR "lockedAt" IS NOT NULL)
    );

-- AccountingPeriod Checks
ALTER TABLE "AccountingPeriod"
    ADD CONSTRAINT "AccountingPeriod_dates_check" CHECK ("startDate" <= "endDate"),
    ADD CONSTRAINT "AccountingPeriod_name_check" CHECK (length(trim("name")) > 0),
    ADD CONSTRAINT "AccountingPeriod_periodNum_check" CHECK (
        ("isAdjustment" = false AND "periodNumber" BETWEEN 1 AND 12) OR 
        ("isAdjustment" = true AND "periodNumber" = 13)
    ),
    ADD CONSTRAINT "AccountingPeriod_status_check" CHECK ("status" IN ('OPEN', 'CLOSED', 'LOCKED')),
    ADD CONSTRAINT "AccountingPeriod_audit_check" CHECK (
        ("status" <> 'CLOSED' OR "closedAt" IS NOT NULL) AND 
        ("status" <> 'LOCKED' OR "lockedAt" IS NOT NULL)
    );

-- GeneralLedgerSetting Checks
ALTER TABLE "GeneralLedgerSetting"
    ADD CONSTRAINT "GLSetting_startMonth_check" CHECK ("fiscalYearStartMonth" BETWEEN 1 AND 12),
    ADD CONSTRAINT "GLSetting_currency_check" CHECK (length("baseCurrency") = 3 AND "baseCurrency" = upper("baseCurrency")),
    ADD CONSTRAINT "GLSetting_threshold_check" CHECK ("makerCheckerThreshold" IS NULL OR "makerCheckerThreshold" >= 0),
    ADD CONSTRAINT "GLSetting_policy_configured_check" CHECK (
        ("isPolicyConfigured" = false AND "revenueRecognitionPolicy" IS NULL) OR
        ("isPolicyConfigured" = true AND "revenueRecognitionPolicy" IS NOT NULL)
    );

-- Account Checks
ALTER TABLE "Account"
    ADD CONSTRAINT "Account_code_check" CHECK (length(trim("accountCode")) > 0),
    ADD CONSTRAINT "Account_name_check" CHECK (length(trim("accountName")) > 0);

-- ============================================================================
-- 9. TRIGGERS (Boundary Containment, Lifecycle & Backward Compatibility)
-- ============================================================================

-- Trigger 1: Synchronize status and isClosed during expand-and-contract phase
CREATE OR REPLACE FUNCTION sync_fiscal_year_is_closed()
RETURNS TRIGGER AS $$
BEGIN
    NEW."isClosed" := (NEW."status" IN ('CLOSED', 'LOCKED'));
    
    IF TG_OP = 'UPDATE' AND OLD."isClosed" IS DISTINCT FROM NEW."isClosed" THEN
        IF NEW."isClosed" = true AND NEW."status" NOT IN ('CLOSED', 'LOCKED') THEN
            NEW."status" := 'CLOSED';
            IF NEW."closedAt" IS NULL THEN
                NEW."closedAt" := CURRENT_TIMESTAMP;
            END IF;
        ELSIF NEW."isClosed" = false AND NEW."status" = 'CLOSED' THEN
            NEW."status" := 'ADJUSTING';
            NEW."closedAt" := NULL;
            NEW."closedById" := NULL;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_sync_fiscal_year_is_closed"
BEFORE INSERT OR UPDATE ON "FiscalYear"
FOR EACH ROW
EXECUTE FUNCTION sync_fiscal_year_is_closed();

-- Trigger 2: Fiscal Year Lifecycle and Immutability Enforcement
CREATE OR REPLACE FUNCTION enforce_fiscal_year_lifecycle()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF OLD."status" IN ('CLOSED', 'LOCKED') THEN
            RAISE EXCEPTION 'Cannot delete FiscalYear % with status %', OLD."id", OLD."status"
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN OLD;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF OLD."status" = 'LOCKED' THEN
            RAISE EXCEPTION 'FiscalYear % is LOCKED and permanently immutable. No updates permitted.', OLD."id"
                USING ERRCODE = 'check_violation';
        END IF;

        IF OLD."status" = NEW."status" THEN
            RETURN NEW;
        END IF;

        IF NOT (
            (OLD."status" = 'PLANNING'  AND NEW."status" = 'OPEN') OR
            (OLD."status" = 'OPEN'      AND NEW."status" = 'ADJUSTING') OR
            (OLD."status" = 'ADJUSTING' AND NEW."status" = 'CLOSED') OR
            (OLD."status" = 'CLOSED'    AND NEW."status" = 'ADJUSTING') OR
            (OLD."status" = 'CLOSED'    AND NEW."status" = 'LOCKED')
        ) THEN
            RAISE EXCEPTION 'Invalid FiscalYear state transition from % to %', OLD."status", NEW."status"
                USING ERRCODE = 'check_violation';
        END IF;

        IF NEW."status" = 'CLOSED' AND NEW."closedAt" IS NULL THEN
            NEW."closedAt" := CURRENT_TIMESTAMP;
        END IF;

        IF NEW."status" = 'LOCKED' AND NEW."lockedAt" IS NULL THEN
            NEW."lockedAt" := CURRENT_TIMESTAMP;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_fiscal_year_lifecycle_enforcement"
BEFORE UPDATE OR DELETE ON "FiscalYear"
FOR EACH ROW
EXECUTE FUNCTION enforce_fiscal_year_lifecycle();

-- Trigger 3: Strengthened Period-Within-Fiscal-Year Trigger (Row-Level Locking FOR SHARE)
CREATE OR REPLACE FUNCTION check_accounting_period_within_fy()
RETURNS TRIGGER AS $$
DECLARE
    fy_row RECORD;
BEGIN
    SELECT "startDate", "endDate", "organizationId", "status"
    INTO fy_row
    FROM "FiscalYear"
    WHERE "id" = NEW."fiscalYearId"
    FOR SHARE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'FiscalYear % does not exist', NEW."fiscalYearId"
            USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF fy_row."organizationId" <> NEW."organizationId" THEN
        RAISE EXCEPTION 'Tenant mismatch: AccountingPeriod organization % does not match FiscalYear organization %',
            NEW."organizationId", fy_row."organizationId"
            USING ERRCODE = 'check_violation';
    END IF;

    IF fy_row."status" = 'LOCKED' THEN
        RAISE EXCEPTION 'Cannot add or modify AccountingPeriod in a LOCKED FiscalYear %', NEW."fiscalYearId"
            USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."startDate" < fy_row."startDate" OR NEW."endDate" > fy_row."endDate" THEN
        RAISE EXCEPTION 'AccountingPeriod dates (% to %) fall outside FiscalYear boundaries (% to %)',
            NEW."startDate", NEW."endDate", fy_row."startDate", fy_row."endDate"
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_accounting_period_within_fy"
BEFORE INSERT OR UPDATE OF "startDate", "endDate", "fiscalYearId", "organizationId"
ON "AccountingPeriod"
FOR EACH ROW
EXECUTE FUNCTION check_accounting_period_within_fy();

-- Trigger 4: Prevent Fiscal Year Boundary Shrinking if Periods Become Orphaned
CREATE OR REPLACE FUNCTION prevent_fiscal_year_period_orphan()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD."startDate" IS DISTINCT FROM NEW."startDate" OR OLD."endDate" IS DISTINCT FROM NEW."endDate" THEN
        PERFORM 1 FROM "AccountingPeriod" 
        WHERE "fiscalYearId" = NEW."id" 
        FOR SHARE;

        IF EXISTS (
            SELECT 1 FROM "AccountingPeriod"
            WHERE "fiscalYearId" = NEW."id"
              AND ("startDate" < NEW."startDate" OR "endDate" > NEW."endDate")
        ) THEN
            RAISE EXCEPTION 'Cannot resize FiscalYear boundaries (% to %): existing AccountingPeriods fall outside the proposed range',
                NEW."startDate", NEW."endDate"
                USING ERRCODE = 'check_violation';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "trg_fiscal_year_prevent_period_orphan"
BEFORE UPDATE OF "startDate", "endDate"
ON "FiscalYear"
FOR EACH ROW
EXECUTE FUNCTION prevent_fiscal_year_period_orphan();

COMMIT;
```

---

## 9. Existing-Data Impact Assessment

| Data Domain | Target Records | Existing State | Post-Migration Corrected State | Data Loss Risk |
|---|---|---|---|:---:|
| **Existing Fiscal Years** | Any records in `FiscalYear` | `isClosed = true` or `false` | `status = 'CLOSED'` (if `isClosed = true`) or `'OPEN'`; `isClosed` retained | **0% (Zero)** |
| **Fiscal Year Audit Dates** | Closed fiscal years | `closedAt` NULL or present | `closedAt` backfilled from `updatedAt` if NULL | **0% (Zero)** |
| **Tenant GL Settings** | Tenants without explicit audit log | `autoPost* = true`, `policy = RECOGNIZE_ON_INVOICE` | Reset to `isPolicyConfigured = false`, `autoPost* = false`, `policy = NULL` | **0% (Zero)** |
| **Audited GL Settings** | Tenants with audit log entry | Explicit settings | `isPolicyConfigured = true`, choices strictly preserved | **0% (Zero)** |
| **Existing Accounts** | 34 Chart of Accounts rows | Standard tree | Unchanged; protected by code/name checks | **0% (Zero)** |
| **Commercial Modules** | `Invoice`, `Payment`, `Expense` | Existing tables | Untouched; zero columns added, altered or dropped | **0% (Zero)** |

---

## 10. Expanded Comprehensive Test Plan (9 Dedicated Suites)

The test suite in `src/__tests__/ledgerStage9b.test.ts` will expand from 45 tests to **75+ tests** covering 9 dedicated categories:

### Suite 1: Existing CLOSED Fiscal Year Data Preservation (Expand-and-Contract)
1. Verify existing fiscal year with `isClosed = true` maps to `status = 'CLOSED'`.
2. Verify `closedAt` is preserved and not overwritten.
3. Verify updating `status = 'CLOSED'` automatically updates `isClosed = true` via trigger.
4. Verify legacy update to `isClosed = true` updates `status = 'CLOSED'`.
5. Verify `isClosed` column continues to exist and return boolean values in Prisma queries.

### Suite 2: Existing Tenant Accounting Settings Preservation
1. Verify tenant with prior `AuditLog` entry retains their chosen `revenueRecognitionPolicy` and `isPolicyConfigured = true`.
2. Verify unconfigured tenant without `AuditLog` has `isPolicyConfigured = false`, `revenueRecognitionPolicy = null`, and `autoPost* = false`.
3. Verify unconfigured tenant attempting to post invoice receives `400 Bad Request` with message: `"Tenant accounting policy is unconfigured. A Finance Administrator must explicitly configure revenue recognition and auto-posting policies."`
4. Verify Finance Administrator can update policy to `RECOGNIZE_ON_FULFILLMENT`, setting `isPolicyConfigured = true` and creating an `AuditLog` entry.

### Suite 3: Concurrent Fiscal-Year Boundary Updates
1. Concurrently execute two boundary update transactions on the same `FiscalYear` using `Promise.all`:
   - Tx 1: Shifts end date from `2027-03-31` to `2027-04-30`.
   - Tx 2: Shifts end date from `2027-03-31` to `2027-02-28`.
2. Verify row-level lock serializes execution; exactly one update commits or boundary overlap exclusion constraint enforces non-overlapping boundaries.

### Suite 4: Concurrent Period Creation and Fiscal-Year Boundary Updates
1. Concurrently execute:
   - Tx 1: `AccountingPeriodService.createPeriod` for Period 12 (`2027-03-01` to `2027-03-31`).
   - Tx 2: `FiscalYearService.updateFiscalYear` shrinking end date to `2027-02-28`.
2. Verify `trg_fiscal_year_prevent_period_orphan` and `trg_accounting_period_within_fy` row locks (`FOR SHARE`) prevent inconsistent state:
   - Either Period 12 inserts first $\implies$ FY update is rejected with check violation error;
   - Or FY update commits first $\implies$ Period 12 insert is rejected because dates fall outside the new boundary.
   - Zero orphaned or out-of-boundary periods exist.

### Suite 5: LOCKED Record Immutability Enforcement
1. Direct database test: Transition FiscalYear to `LOCKED`.
2. Attempt `UPDATE "FiscalYear" SET "name" = 'Hacked' WHERE id = :id` $\implies$ Rejected by `trg_fiscal_year_lifecycle_enforcement`.
3. Attempt `DELETE FROM "FiscalYear" WHERE id = :id` $\implies$ Rejected by `trg_fiscal_year_lifecycle_enforcement`.
4. Attempt `UPDATE "FiscalYear" SET "status" = 'OPEN' WHERE id = :id` $\implies$ Rejected with error `"FiscalYear is LOCKED and permanently immutable"`.
5. Attempt `INSERT INTO "AccountingPeriod"` under a `LOCKED` fiscal year $\implies$ Rejected by `trg_accounting_period_within_fy`.

### Suite 6: Date-Only Leap-Year Boundary Math
1. Generate periods for leap year FY 2027–2028 (February 2028):
   - Period 11 start date is strictly `'2028-02-01'`, end date is strictly `'2028-02-29'`.
   - No `23:59:59.999Z` time string is present in payloads or database.
2. Generate periods for non-leap year FY 2026–2027 (February 2027):
   - Period 11 start date is strictly `'2027-02-01'`, end date is strictly `'2027-02-28'`.
3. Verify Period 13 date math:
   - Period 13 start date is `'2027-03-31'`, end date is `'2027-03-31'`, with `isAdjustment = true`.

### Suite 7: Tenant Membership Update and Deletion Behavior
1. Close an accounting period with `closedById = user1` (member of Tenant A).
2. Attempt to update `OrganizationMembership.organizationId` $\implies$ Rejected by `ON UPDATE RESTRICT`.
3. Mark `OrganizationMembership.isActive = false` (soft deletion) $\implies$ Period `closedById` remains `user1`, attribution intact.
4. Physically delete `OrganizationMembership` $\implies$ PostgreSQL sets `AccountingPeriod.closedById = NULL`, while `organizationId` remains unchanged.
5. Attempt to close period in Tenant A using `closedById` from Tenant B $\implies$ Rejected by composite foreign key `AccountingPeriod_organizationId_closedById_fkey`.

### Suite 8: Revenue Policy Configuration Consistency
1. Insert `GeneralLedgerSetting` with `isPolicyConfigured = false` and `revenueRecognitionPolicy = 'RECOGNIZE_ON_INVOICE'` $\implies$ Rejected by `GLSetting_policy_configured_check`.
2. Insert `GeneralLedgerSetting` with `isPolicyConfigured = true` and `revenueRecognitionPolicy = NULL` $\implies$ Rejected by `GLSetting_policy_configured_check`.
3. Insert `GeneralLedgerSetting` with `isPolicyConfigured = false` and `revenueRecognitionPolicy = NULL` $\implies$ Accepted.
4. Insert `GeneralLedgerSetting` with `isPolicyConfigured = true` and `revenueRecognitionPolicy = 'RECOGNIZE_ON_FULFILLMENT'` $\implies$ Accepted.

### Suite 9: Full Regression & Prisma Checksum CI Verification
1. Verify `prisma migrate status` on target environment reports 0 drift and 0 unapplied historical migrations.
2. Verify bitwise SHA-256 parity for all migration scripts:
   - `20261130000000_stage_9b_general_ledger_foundation`: `a9150635caed167b516ffe8181a51640045a1290d00d637a61b086abdf9da871`
3. Execute all 16 test suites: 100% passing (369 existing + 30+ new Stage 9B tests).
4. Verify TypeScript compilation: 0 errors (`tsc --noEmit` exits 0).

---

## 11. Rollback & Recovery Runbook

1. **Pre-Migration Safety Snapshot**:
   - Dump file: `D:\Development\Project\work\backups\pre_stage9b_backup_20261130_192045.dump`
   - Verified SHA-256: `0C6FD1BEDE674A696BF1B5F5612BD6AAFEBA32D1D341D3557DC54EF40522F3D5`
2. **ACID Transaction Rollback**:
   - The entire corrective migration is wrapped in `BEGIN; ... COMMIT;`.
   - If any constraint, index, or trigger statement fails during execution, PostgreSQL rolls back 100% of the DDL and DML operations.
3. **Manual Down-Migration Script (Contingency)**:
   In the event of an approved post-migration rollback, the down-script safely drops the added constraints, triggers, and enum:
   ```sql
   BEGIN;
   DROP TRIGGER IF EXISTS "trg_fiscal_year_prevent_period_orphan" ON "FiscalYear";
   DROP TRIGGER IF EXISTS "trg_accounting_period_within_fy" ON "AccountingPeriod";
   DROP TRIGGER IF EXISTS "trg_fiscal_year_lifecycle_enforcement" ON "FiscalYear";
   DROP TRIGGER IF EXISTS "trg_sync_fiscal_year_is_closed" ON "FiscalYear";
   
   DROP FUNCTION IF EXISTS prevent_fiscal_year_period_orphan();
   DROP FUNCTION IF EXISTS check_accounting_period_within_fy();
   DROP FUNCTION IF EXISTS enforce_fiscal_year_lifecycle();
   DROP FUNCTION IF EXISTS sync_fiscal_year_is_closed();
   
   ALTER TABLE "GeneralLedgerSetting" DROP CONSTRAINT IF EXISTS "GLSetting_policy_configured_check";
   ALTER TABLE "GeneralLedgerSetting" DROP COLUMN IF EXISTS "isPolicyConfigured";
   ALTER TABLE "GeneralLedgerSetting" DROP COLUMN IF EXISTS "gstProfileConfirmed";
   
   ALTER TABLE "AccountingPeriod" DROP CONSTRAINT IF EXISTS "AccountingPeriod_organizationId_closedById_fkey";
   ALTER TABLE "AccountingPeriod" DROP CONSTRAINT IF EXISTS "AccountingPeriod_organizationId_lockedById_fkey";
   ALTER TABLE "AccountingPeriod" DROP CONSTRAINT IF EXISTS "AccountingPeriod_regular_no_overlap_excl";
   DROP INDEX IF EXISTS "AccountingPeriod_org_fy_single_adjustment_idx";
   ALTER TABLE "AccountingPeriod" DROP COLUMN IF EXISTS "isAdjustment";
   
   ALTER TABLE "FiscalYear" DROP CONSTRAINT IF EXISTS "FiscalYear_organizationId_closedById_fkey";
   ALTER TABLE "FiscalYear" DROP CONSTRAINT IF EXISTS "FiscalYear_organizationId_lockedById_fkey";
   ALTER TABLE "FiscalYear" DROP CONSTRAINT IF EXISTS "FiscalYear_no_overlap_excl";
   ALTER TABLE "FiscalYear" DROP COLUMN IF EXISTS "status";
   ALTER TABLE "FiscalYear" DROP COLUMN IF EXISTS "closedAt";
   ALTER TABLE "FiscalYear" DROP COLUMN IF EXISTS "closedById";
   ALTER TABLE "FiscalYear" DROP COLUMN IF EXISTS "lockedAt";
   ALTER TABLE "FiscalYear" DROP COLUMN IF EXISTS "lockedById";
   
   DROP TYPE IF EXISTS "FiscalYearStatus";
   COMMIT;
   ```

---

## 12. Gate B Checklist & Final Recommendation

| Checkpoint | Target Standard | Status in Plan v2.0.0 |
|---|---|:---:|
| **Fiscal Year Data Preservation** | Expand-and-contract strategy; backfill status; preserve existing CLOSED; retain `isClosed`; sync trigger | **COMPLETED & SPECIFIED** |
| **Existing Accounting Settings** | Audit log inspection; safe backfill; unconfigured status; no silent auto-post | **COMPLETED & SPECIFIED** |
| **Trigger Concurrency Hardening** | `FOR SHARE` row locking; same-tenant validation; boundary shrinking prevention trigger | **COMPLETED & SPECIFIED** |
| **State Transitions & Immutability** | 5-state machine; DB trigger enforcement; `LOCKED` record immutability; Stage 9C closing calculation deferral | **COMPLETED & SPECIFIED** |
| **Date Type Consistency** | Pure `DATE` / date-only semantics; elimination of `23:59:59.999Z`; inclusive range math | **COMPLETED & SPECIFIED** |
| **Tenant Actor Foreign Keys** | Scoped to `OrganizationMembership`; `ON UPDATE RESTRICT`; `ON DELETE SET NULL ("closedById")`; soft-delete audit trail | **COMPLETED & SPECIFIED** |
| **Constraint Matrix Reconciliation** | Exactly 15 CHECK, 2 Exclusion, 1 Partial Unique, 4 Triggers, 5 Composite Foreign Keys documented | **COMPLETED & SPECIFIED** |
| **Migration Transaction Safety** | Wrapped in `BEGIN; ... COMMIT;`; safe `btree_gist` privilege handling; prior migration untouched | **COMPLETED & SPECIFIED** |
| **Expanded Test Plan** | 9 detailed test suites covering all edge cases, concurrency races, and constraints | **COMPLETED & SPECIFIED** |

---

> [!CAUTION]
> **GATE B FINAL HOLD CONFIRMATION**  
> **GATE B REMAINS STRICTLY ON HOLD.**  
> - No source code files in `src/` or `tests/` have been modified.  
> - No Prisma schema changes have been written to `prisma/schema.prisma`.  
> - No migrations have been created, modified, or executed.  
> - No connections to Neon, production, or `zyoris_test` have been made.  
>  
> This specification is presented for your review and explicit approval.
