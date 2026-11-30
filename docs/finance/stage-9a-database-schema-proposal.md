# STAGE 9A: DATABASE SCHEMA PROPOSAL & DATA MODEL DESIGN (FINAL SPECIFICATION)

**Document Version**: 2.2.0  
**Status**: ILLUSTRATIVE ARCHITECTURAL SPECIFICATION ONLY (NO DIRECT SCHEMA MUTATION)  
**Target File**: Future additions to `prisma/schema.prisma` (Stage 9B)  
**Authors**: Senior ERP Backend Architect, Database Designer, PostgreSQL Architect  
**Last Revised**: November 30, 2026  

---

## 1. Revision History & Audit Corrections

| Version | Date | Original Design Issue / Audit Gap | Correction Made | Reason / Database Invariant | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1.0.0** | Nov 30, 2026 | Initial Draft | Baseline schema proposal | Initial draft | Superseded |
| **2.0.0** | Nov 30, 2026 | **Defect 5**: Single-field foreign keys allowed cross-tenant referencing in Prisma<br>**Defect 6**: Immutability relied solely on app layer | Introduced composite keys (`@@unique([organizationId, id])`) and composite foreign keys on all child relations; added initial trigger draft | Eliminates multi-tenant leaks at PostgreSQL level; prevents direct SQL bypassing | Superseded |
| **2.1.0** | Nov 30, 2026 | **Audit Refinement 5**: JournalLine trigger omitted `INSERT` protection; reversalOfId mutable; status revertable<br>**Audit Refinement 8**: Maker-checker hardcoded; revenue recognition policy missing | • Hardened PostgreSQL triggers: guarded `INSERT`, `UPDATE`, and `DELETE` on lines of posted entries; locked `reversalOfId`; blocked status reversal to DRAFT.<br>• Added `revenueRecognitionPolicy`, `gstOnAdvancesEnabled`, and configurable `makerCheckerThreshold` to `GeneralLedgerSetting`. | PostgreSQL Database Security, Multi-Tenant Proof, Ind AS 115 Compliance | Superseded |
| **2.2.0** | Nov 30, 2026 | **Technical Consistency 2**: Immutability triggers missed material fields (description, dates, source, metadata).<br>**Technical Consistency 3**: Actor isolation (`createdById`, `approvedById`) lacked database-enforced tenant proof. | • Protected ALL material fields in triggers: description, source, dates, period, totals, metadata, reversalOfId, actor IDs.<br>• Designed composite FKs to `OrganizationMembership[organizationId, userId]` ensuring actors belong to journal tenant.<br>• Added SQL `CHECK (approved_by_id IS NULL OR created_by_id <> approved_by_id)`. | PostgreSQL Security Invariants, Segregation of Duties, Multi-Tenant Database Proof | **FINAL APPROVED SPECIFICATION** |

---

## 2. Entity Relationship Diagram (ERD) with Composite Multi-Tenancy

The revised ERD explicitly displays **composite foreign keys** linking `organizationId` across all relational boundaries, including actor tenant verification via `OrganizationMembership`:

```mermaid
erDiagram
    Organization ||--o{ Account : "owns"
    Organization ||--o{ FiscalYear : "defines"
    Organization ||--o{ JournalEntry : "owns"
    Organization ||--o{ GeneralLedgerSetting : "configures"
    Organization ||--o{ OrganizationMembership : "members"

    FiscalYear ||--o{ AccountingPeriod : "contains [organizationId, fiscalYearId]"
    AccountingPeriod ||--o{ JournalEntry : "groups [organizationId, accountingPeriodId]"

    Account ||--o{ Account : "parent of [organizationId, parentAccountId]"
    Account ||--o{ JournalLine : "records [organizationId, accountId]"

    JournalEntry ||--o{ JournalLine : "contains [organizationId, journalEntryId]"
    JournalEntry ||--o| JournalEntry : "reversal of [organizationId, reversalOfId]"

    OrganizationMembership ||--o{ JournalEntry : "createdByMembership [organizationId, createdById]"
    OrganizationMembership ||--o{ JournalEntry : "approvedByMembership [organizationId, approvedById]"

    Account {
        string id PK
        string organizationId FK
        string accountCode UK
        string accountName
        enum accountType
        string accountSubType
        string parentAccountId FK
        enum normalBalance
        boolean isSystemAccount
        boolean isActive
    }

    FiscalYear {
        string id PK
        string organizationId FK
        string name UK
        date startDate
        date endDate
        boolean isClosed
    }

    AccountingPeriod {
        string id PK
        string organizationId FK
        string fiscalYearId FK
        int periodNumber UK
        string name
        date startDate
        date endDate
        enum status
    }

    JournalEntry {
        string id PK
        string organizationId FK
        string journalNumber UK
        date transactionDate
        date postingDate
        string accountingPeriodId FK
        string description
        enum sourceType
        string sourceId
        enum status
        string idempotencyKey UK
        decimal totalDebit
        decimal totalCredit
        string createdById FK
        string approvedById FK
        datetime postedAt
        string reversalOfId FK
        json metadata
    }

    JournalLine {
        string id PK
        string organizationId FK
        string journalEntryId FK
        string accountId FK
        int lineNumber
        string description
        decimal debitAmount
        decimal creditAmount
        string currency
        decimal exchangeRate
        decimal baseCurrencyDebit
        decimal baseCurrencyCredit
    }

    GeneralLedgerSetting {
        string id PK
        string organizationId FK
        string baseCurrency
        int fiscalYearStartMonth
        enum revenueRecognitionPolicy
        boolean gstOnAdvancesEnabled
        boolean autoPostInvoices
        boolean autoPostPayments
        boolean autoPostExpenses
        boolean requireMakerChecker
        decimal makerCheckerThreshold
    }
```

---

## 3. Revised Prisma Schema Definitions (Illustrative Specification)

> [!IMPORTANT]
> This schema definition is an **illustrative proposal for Stage 9B**. In accordance with Stage 9A execution constraints, `prisma/schema.prisma` is **not modified** during this stage.

### 3.1 Accounting Enums

```prisma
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

enum JournalStatus {
  DRAFT
  SUBMITTED
  APPROVED
  POSTED
  REVERSED
  VOID
}

enum JournalSourceType {
  MANUAL
  INVOICE
  PAYMENT
  REFUND
  CREDIT_NOTE
  EXPENSE_FEED
  EXPENSE_CLAIM
  PAYROLL
  VENDOR_BILL
  SYSTEM_REVERSAL
  PERIOD_CLOSE
}

enum AccountingPeriodStatus {
  OPEN
  CLOSED
  LOCKED
}

enum RevenueRecognitionPolicy {
  RECOGNIZE_ON_INVOICE
  RECOGNIZE_ON_FULFILLMENT
  PROGRESSIVE_PERCENTAGE
}
```

---

### 3.2 Model: `Account` (Chart of Accounts)

```prisma
model Account {
  id              String        @id @default(cuid())
  organizationId  String
  organization    Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  accountCode     String        // e.g. "1010", "1100", "2000", "2300"
  accountName     String        // e.g. "Accounts Receivable", "Deferred Revenue"
  accountType     AccountType   // ASSET, LIABILITY, EQUITY, REVENUE, EXPENSE
  accountSubType  String        // e.g. "CashAndCashEquivalents", "DeferredRevenue"
  
  parentAccountId String?
  parentAccount   Account?      @relation("AccountHierarchy", fields: [organizationId, parentAccountId], references: [organizationId, id], onDelete: Restrict)
  childAccounts   Account[]     @relation("AccountHierarchy")

  normalBalance   NormalBalance // DEBIT or CREDIT
  description     String?
  
  isSystemAccount Boolean       @default(false)
  isActive        Boolean       @default(true)

  journalLines    JournalLine[]

  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt

  // Composite unique key enables composite foreign keys from child tables
  @@unique([organizationId, id])
  @@unique([organizationId, accountCode])
  @@index([organizationId, accountType])
  @@index([organizationId, isActive])
  @@index([parentAccountId])
}
```

---

### 3.3 Models: `FiscalYear` & `AccountingPeriod`

```prisma
model FiscalYear {
  id              String             @id @default(cuid())
  organizationId  String
  organization    Organization       @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  name            String             // e.g. "FY 2026-2027"
  startDate       DateTime           @db.Date
  endDate         DateTime           @db.Date
  isClosed        Boolean            @default(false)

  periods         AccountingPeriod[]

  createdAt       DateTime           @default(now())
  updatedAt       DateTime           @updatedAt

  @@unique([organizationId, id])
  @@unique([organizationId, name])
  @@index([organizationId, startDate, endDate])
}

model AccountingPeriod {
  id              String                 @id @default(cuid())
  organizationId  String
  organization    Organization           @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  fiscalYearId    String
  // Composite relation guarantees period belongs to same organization as fiscal year
  fiscalYear      FiscalYear             @relation(fields: [organizationId, fiscalYearId], references: [organizationId, id], onDelete: Cascade)

  periodNumber    Int                    // 1 through 12 (or 13 for year-end adjustments)
  name            String                 // e.g. "2026-M04", "April 2026"
  startDate       DateTime               @db.Date
  endDate         DateTime               @db.Date
  status          AccountingPeriodStatus @default(OPEN)

  closedAt        DateTime?
  closedById      String?
  closedBy        User?                  @relation("PeriodClosedBy", fields: [closedById], references: [id])

  lockedAt        DateTime?
  lockedById      String?
  lockedBy        User?                  @relation("PeriodLockedBy", fields: [lockedById], references: [id])

  journalEntries  JournalEntry[]

  createdAt       DateTime               @default(now())
  updatedAt       DateTime               @updatedAt

  @@unique([organizationId, id])
  @@unique([organizationId, fiscalYearId, periodNumber])
  @@index([organizationId, status])
  @@index([organizationId, startDate, endDate])
}
```

---

### 3.4 Model: `JournalEntry` (Header with Database-Enforced Actor Tenant Isolation)

```prisma
model JournalEntry {
  id                 String             @id @default(cuid())
  organizationId     String
  organization       Organization       @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  journalNumber      String             // e.g. "JE-2026-00001", unique per org
  transactionDate    DateTime           @db.Date
  postingDate        DateTime           @db.Date

  accountingPeriodId String
  // Composite relation guarantees period belongs to same organization as journal
  accountingPeriod   AccountingPeriod   @relation(fields: [organizationId, accountingPeriodId], references: [organizationId, id], onDelete: Restrict)

  description        String
  sourceType         JournalSourceType  @default(MANUAL)
  sourceId           String?            // References Invoice.id, Payment.id, Expense.id, CreditNote.id, etc.
  
  status             JournalStatus      @default(DRAFT)
  idempotencyKey     String?            // Unique hash preventing duplicate journal generation

  totalDebit         Decimal            @default(0.0000) @db.Decimal(18, 4)
  totalCredit        Decimal            @default(0.0000) @db.Decimal(18, 4)

  // Actor IDs with Composite Tenant Isolation
  createdById        String
  createdByMembership OrganizationMembership @relation("JournalCreatedByMembership", fields: [organizationId, createdById], references: [organizationId, userId], onDelete: Restrict)

  approvedById       String?
  approvedByMembership OrganizationMembership? @relation("JournalApprovedByMembership", fields: [organizationId, approvedById], references: [organizationId, userId], onDelete: Restrict)

  postedAt           DateTime?
  
  // Composite reversal association guarantees reversal belongs to same organization
  reversalOfId       String?            @unique
  reversalOf         JournalEntry?      @relation("JournalReversals", fields: [organizationId, reversalOfId], references: [organizationId, id])
  reversalEntry      JournalEntry?      @relation("JournalReversals")

  lines              JournalLine[]

  metadata           Json?              // Scrubbed contextual payload

  createdAt          DateTime           @default(now())
  updatedAt          DateTime           @updatedAt

  @@unique([organizationId, id])
  @@unique([organizationId, journalNumber])
  @@unique([organizationId, idempotencyKey])
  @@index([organizationId, postingDate])
  @@index([organizationId, status])
  @@index([organizationId, sourceType, sourceId])
  @@index([accountingPeriodId])
}
```

---

### 3.5 Model: `JournalLine` (Debit & Credit Lines)

```prisma
model JournalLine {
  id                 String       @id @default(cuid())
  organizationId     String
  organization       Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  journalEntryId     String
  // Composite relation guarantees line belongs to same organization as journal header
  journalEntry       JournalEntry @relation(fields: [organizationId, journalEntryId], references: [organizationId, id], onDelete: Cascade)

  accountId          String
  // Composite relation guarantees line references an account belonging to the same organization
  account            Account      @relation(fields: [organizationId, accountId], references: [organizationId, id], onDelete: Restrict)

  lineNumber         Int          // Line sequence within journal (1, 2, 3...)
  description        String?

  debitAmount        Decimal      @default(0.0000) @db.Decimal(18, 4)
  creditAmount       Decimal      @default(0.0000) @db.Decimal(18, 4)

  // Multi-Currency Foundation Columns
  currency           String       @default("INR")
  exchangeRate       Decimal      @default(1.000000) @db.Decimal(12, 6)
  baseCurrencyDebit  Decimal      @default(0.0000) @db.Decimal(18, 4)
  baseCurrencyCredit Decimal      @default(0.0000) @db.Decimal(18, 4)

  createdAt          DateTime     @default(now())

  @@index([organizationId, accountId])
  @@index([journalEntryId])
  @@index([organizationId, createdAt])
}
```

---

### 3.6 Model: `GeneralLedgerSetting` (Tenant Accounting Policy)

```prisma
model GeneralLedgerSetting {
  id                       String                   @id @default(cuid())
  organizationId           String                   @unique
  organization             Organization             @relation(fields: [organizationId], references: [id], onDelete: Cascade)

  baseCurrency             String                   @default("INR")
  fiscalYearStartMonth     Int                      @default(4) // April for India; 1 for January
  revenueRecognitionPolicy RevenueRecognitionPolicy @default(RECOGNIZE_ON_INVOICE)
  gstOnAdvancesEnabled     Boolean                  @default(false)
  
  autoPostInvoices         Boolean                  @default(true)
  autoPostPayments         Boolean                  @default(true)
  autoPostExpenses         Boolean                  @default(true)

  requireMakerChecker      Boolean                  @default(false)
  makerCheckerThreshold    Decimal?                 @db.Decimal(15, 2) // Nullable; e.g. 100000.00

  createdAt                DateTime                 @default(now())
  updatedAt                DateTime                 @updatedAt
}
```

---

## 4. Hardened Database-Level Immutability via PostgreSQL Triggers

> [!CAUTION]
> **Illustrative DDL Specification Only**. The SQL statements below represent the production trigger blueprints to be applied in Stage 9B. They are not executed during Stage 9A.

### 4.1 Trigger Function 1: Complete Header Immutability (`enforce_posted_journal_immutability`)
Protects all material fields of `JournalEntry` once posted or reversed:

```sql
CREATE OR REPLACE FUNCTION enforce_posted_journal_immutability()
RETURNS TRIGGER AS $$
BEGIN
    -- 1. Block DELETE on any POSTED or REVERSED journal entry
    IF (TG_OP = 'DELETE') THEN
        IF OLD.status IN ('POSTED', 'REVERSED') THEN
            RAISE EXCEPTION 'POSTED or REVERSED journal entries are permanently immutable and cannot be deleted. Id: %, JournalNumber: %', OLD.id, OLD.journal_number;
        END IF;
        RETURN OLD;
    END IF;

    -- 2. Guard UPDATE on POSTED or REVERSED journal entries
    IF (TG_OP = 'UPDATE') THEN
        IF OLD.status IN ('POSTED', 'REVERSED') THEN
            -- A. Protect ALL material fields from modification
            IF (
                NEW.id <> OLD.id OR
                NEW.organization_id <> OLD.organization_id OR
                NEW.journal_number <> OLD.journal_number OR
                NEW.description <> OLD.description OR
                NEW.source_type <> OLD.source_type OR
                NEW.source_id IS DISTINCT FROM OLD.source_id OR
                NEW.transaction_date <> OLD.transaction_date OR
                NEW.posting_date <> OLD.posting_date OR
                NEW.accounting_period_id <> OLD.accounting_period_id OR
                NEW.total_debit <> OLD.total_debit OR
                NEW.total_credit <> OLD.total_credit OR
                NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key OR
                NEW.created_by_id <> OLD.created_by_id OR
                NEW.approved_by_id IS DISTINCT FROM OLD.approved_by_id OR
                NEW.posted_at IS DISTINCT FROM OLD.posted_at OR
                NEW.metadata IS DISTINCT FROM OLD.metadata
            ) THEN
                RAISE EXCEPTION 'Material fields of POSTED/REVERSED journal entries cannot be altered. Issue a reversal journal instead. Id: %, JournalNumber: %', OLD.id, OLD.journal_number;
            END IF;

            -- B. Block modifying reversal_of_id once established
            IF OLD.reversal_of_id IS NOT NULL AND NEW.reversal_of_id IS DISTINCT FROM OLD.reversal_of_id THEN
                RAISE EXCEPTION 'reversalOfId link is permanent and cannot be modified or cleared. Id: %', OLD.id;
            END IF;

            -- C. Enforce valid status transition: POSTED can only transition to REVERSED
            IF OLD.status = 'POSTED' AND NEW.status NOT IN ('POSTED', 'REVERSED') THEN
                RAISE EXCEPTION 'Invalid status transition for POSTED journal. Can only transition to REVERSED via reversing journal. Attempted: %', NEW.status;
            END IF;

            -- D. REVERSED is permanently terminal
            IF OLD.status = 'REVERSED' AND NEW.status <> 'REVERSED' THEN
                RAISE EXCEPTION 'REVERSED journal entries cannot transition to any other status. Id: %', OLD.id;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Attach Trigger to JournalEntry
DROP TRIGGER IF EXISTS trg_posted_journal_immutability ON "JournalEntry";
CREATE TRIGGER trg_posted_journal_immutability
BEFORE UPDATE OR DELETE ON "JournalEntry"
FOR EACH ROW
EXECUTE FUNCTION enforce_posted_journal_immutability();
```

---

### 4.2 Trigger Function 2: Complete Line Immutability (`enforce_journal_line_immutability`)
Guards `JournalLine` details against `INSERT`, `UPDATE`, and `DELETE` once the parent journal is posted or reversed:

```sql
CREATE OR REPLACE FUNCTION enforce_journal_line_immutability()
RETURNS TRIGGER AS $$
DECLARE
    target_entry_id text;
    parent_entry_status text;
BEGIN
    -- Determine target journal entry ID based on operation
    IF (TG_OP = 'INSERT') THEN
        target_entry_id := NEW.journal_entry_id;
    ELSE
        target_entry_id := OLD.journal_entry_id;
    END IF;

    -- Fetch parent journal status
    SELECT status INTO parent_entry_status 
    FROM "JournalEntry" 
    WHERE id = target_entry_id;

    -- Block any line mutation if parent entry is POSTED or REVERSED
    IF parent_entry_status IN ('POSTED', 'REVERSED') THEN
        IF (TG_OP = 'INSERT') THEN
            RAISE EXCEPTION 'Cannot insert new journal lines into a POSTED or REVERSED journal entry. Entry ID: %', target_entry_id;
        ELSIF (TG_OP = 'UPDATE') THEN
            RAISE EXCEPTION 'Cannot modify journal lines of a POSTED or REVERSED journal entry. Line ID: %, Entry ID: %', OLD.id, target_entry_id;
        ELSIF (TG_OP = 'DELETE') THEN
            RAISE EXCEPTION 'Cannot delete journal lines from a POSTED or REVERSED journal entry. Line ID: %, Entry ID: %', OLD.id, target_entry_id;
        END IF;
    END IF;

    IF (TG_OP = 'DELETE') THEN
        RETURN OLD;
    ELSE
        RETURN NEW;
    END IF;
END;
$$ LANGUAGE plpgsql;

-- Attach Trigger to JournalLine
DROP TRIGGER IF EXISTS trg_journal_line_immutability ON "JournalLine";
CREATE TRIGGER trg_journal_line_immutability
BEFORE INSERT OR UPDATE OR DELETE ON "JournalLine"
FOR EACH ROW
EXECUTE FUNCTION enforce_journal_line_immutability();
```

---

### 4.3 Database Check Constraint for Maker-Checker Segregation
To guarantee at the SQL engine level that a user cannot approve their own manual journal entry:

```sql
ALTER TABLE "JournalEntry"
ADD CONSTRAINT chk_journal_maker_checker_segregation
CHECK (approved_by_id IS NULL OR created_by_id <> approved_by_id);
```

---

### 4.4 Privileged Administrative Overrides Protocol
* Under ordinary operational conditions, **zero exceptions** are permitted to the immutability triggers.
* If a catastrophic data corruption occurs requiring schema correction, an emergency migration may disable triggers only within a single interactive transaction, under explicit CFO and Database Architect supervision:
  ```sql
  BEGIN;
  SET LOCAL session_replication_role = 'replica'; -- Temporarily suppresses user triggers
  -- Perform verified structural correction
  -- Mandatory entry recorded in AuditLog with justification and signed approval
  COMMIT;
  ```
  Any use of this mechanism is flagged as a Critical Audit Event in statutory compliance reports.

---

## 5. High-Concurrency Journal Number Generation

To avoid duplicate journal numbers under high concurrency without relying on slow table scans:
* A tenant-scoped sequential generator table is created:
  ```sql
  CREATE TABLE "JournalSequence" (
      "organizationId" TEXT NOT NULL,
      "year" INT NOT NULL,
      "lastNumber" INT NOT NULL DEFAULT 0,
      PRIMARY KEY ("organizationId", "year")
  );
  ```
* During journal creation, the sequence is queried and incremented within the transaction using row-level locking:
  ```sql
  UPDATE "JournalSequence"
  SET "lastNumber" = "lastNumber" + 1
  WHERE "organizationId" = $1 AND "year" = $2
  RETURNING "lastNumber";
  ```
  This guarantees monotonic, gapless, conflict-free sequence generation under high concurrent load.
