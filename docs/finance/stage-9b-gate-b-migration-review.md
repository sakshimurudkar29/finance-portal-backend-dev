# STAGE 9B – GATE B MIGRATION REVIEW PACKAGE
## General Ledger Foundation: Chart of Accounts, Fiscal Year & Accounting Periods

**Author**: Senior Backend Architect & Database Migration Specialist  
**Project**: Zyoris Finance Portal Backend  
**Stage**: Stage 9B – Gate B Review  
**Timestamp**: November 30, 2026 – 20:30:00 IST  
**Status**: **GATE B HELD – AWAITING EXPLICIT USER APPROVAL**  
**Migration Target**: `localhost:5433 / zyoris_test` (Persistent Local Database)

---

> [!IMPORTANT]
> **GATE B SAFETY GUARANTEE**  
> Under no circumstances has the persistent local database (`zyoris_test`) or remote cloud database (Neon) been modified.  
> The migration has been tested and verified **only** on the isolated disposable database (`zyoris_test_stage9b_disposable`).  
> All 16 regression test suites (369/369 tests) are passing.  
> Execution against `zyoris_test` is strictly paused pending your explicit review and authorization.

---

## 1. Complete Contents of Migration SQL

**File**: `prisma/migrations/20261130000000_stage_9b_general_ledger_foundation/migration.sql`  
**Characteristics**: 100% Additive DDL | 0 Table Drops | 0 Column Drops | 0 Alterations of Existing Columns

```sql
-- Stage 9B: General Ledger Foundation (Chart of Accounts, Fiscal Year, Accounting Period, GL Settings)
-- Migration: 20261130000000_stage_9b_general_ledger_foundation

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "NormalBalance" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "AccountingPeriodStatus" AS ENUM ('OPEN', 'CLOSED', 'LOCKED');

-- CreateEnum
CREATE TYPE "RevenueRecognitionPolicy" AS ENUM ('RECOGNIZE_ON_INVOICE', 'RECOGNIZE_ON_FULFILLMENT', 'PROGRESSIVE_PERCENTAGE');

-- CreateTable: Account
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountType" "AccountType" NOT NULL,
    "accountSubType" TEXT NOT NULL,
    "parentAccountId" TEXT,
    "normalBalance" "NormalBalance" NOT NULL,
    "description" TEXT,
    "isSystemAccount" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable: FiscalYear
CREATE TABLE "FiscalYear" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable: AccountingPeriod
CREATE TABLE "AccountingPeriod" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "periodNumber" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "AccountingPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "lockedAt" TIMESTAMP(3),
    "lockedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable: GeneralLedgerSetting
CREATE TABLE "GeneralLedgerSetting" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL DEFAULT 'INR',
    "fiscalYearStartMonth" INTEGER NOT NULL DEFAULT 4,
    "revenueRecognitionPolicy" "RevenueRecognitionPolicy" NOT NULL DEFAULT 'RECOGNIZE_ON_INVOICE',
    "gstOnAdvancesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "autoPostInvoices" BOOLEAN NOT NULL DEFAULT true,
    "autoPostPayments" BOOLEAN NOT NULL DEFAULT true,
    "autoPostExpenses" BOOLEAN NOT NULL DEFAULT true,
    "requireMakerChecker" BOOLEAN NOT NULL DEFAULT false,
    "makerCheckerThreshold" DECIMAL(15,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeneralLedgerSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: Account Indexes & Composite Keys
CREATE INDEX "Account_organizationId_accountType_idx" ON "Account"("organizationId", "accountType");
CREATE INDEX "Account_organizationId_isActive_idx" ON "Account"("organizationId", "isActive");
CREATE INDEX "Account_parentAccountId_idx" ON "Account"("parentAccountId");
CREATE UNIQUE INDEX "Account_organizationId_id_key" ON "Account"("organizationId", "id");
CREATE UNIQUE INDEX "Account_organizationId_accountCode_key" ON "Account"("organizationId", "accountCode");

-- CreateIndex: FiscalYear Indexes & Composite Keys
CREATE INDEX "FiscalYear_organizationId_startDate_endDate_idx" ON "FiscalYear"("organizationId", "startDate", "endDate");
CREATE UNIQUE INDEX "FiscalYear_organizationId_id_key" ON "FiscalYear"("organizationId", "id");
CREATE UNIQUE INDEX "FiscalYear_organizationId_name_key" ON "FiscalYear"("organizationId", "name");

-- CreateIndex: AccountingPeriod Indexes & Composite Keys
CREATE INDEX "AccountingPeriod_organizationId_status_idx" ON "AccountingPeriod"("organizationId", "status");
CREATE INDEX "AccountingPeriod_organizationId_startDate_endDate_idx" ON "AccountingPeriod"("organizationId", "startDate", "endDate");
CREATE UNIQUE INDEX "AccountingPeriod_organizationId_id_key" ON "AccountingPeriod"("organizationId", "id");
CREATE UNIQUE INDEX "AccountingPeriod_organizationId_fiscalYearId_periodNumber_key" ON "AccountingPeriod"("organizationId", "fiscalYearId", "periodNumber");

-- CreateIndex: GeneralLedgerSetting Unique Key
CREATE UNIQUE INDEX "GeneralLedgerSetting_organizationId_key" ON "GeneralLedgerSetting"("organizationId");

-- AddForeignKey: Account
ALTER TABLE "Account" ADD CONSTRAINT "Account_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Account" ADD CONSTRAINT "Account_organizationId_parentAccountId_fkey" FOREIGN KEY ("organizationId", "parentAccountId") REFERENCES "Account"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: FiscalYear
ALTER TABLE "FiscalYear" ADD CONSTRAINT "FiscalYear_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: AccountingPeriod
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_organizationId_fiscalYearId_fkey" FOREIGN KEY ("organizationId", "fiscalYearId") REFERENCES "FiscalYear"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: GeneralLedgerSetting
ALTER TABLE "GeneralLedgerSetting" ADD CONSTRAINT "GeneralLedgerSetting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

---

## 2. Prisma Schema Diff (New Models, Enums, Indexes, Relations)

### 2.1 Newly Added Enums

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

### 2.2 Newly Added Models

```prisma
model Account {
  id              String        @id @default(cuid())
  organizationId  String
  accountCode     String
  accountName     String
  accountType     AccountType
  accountSubType  String
  parentAccountId String?
  normalBalance   NormalBalance
  description     String?
  isSystemAccount Boolean       @default(false)
  isActive        Boolean       @default(true)
  createdAt       DateTime      @default(now())
  updatedAt       DateTime      @updatedAt

  organization   Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  parentAccount  Account?     @relation("AccountHierarchy", fields: [organizationId, parentAccountId], references: [organizationId, id], onDelete: Restrict)
  childAccounts  Account[]    @relation("AccountHierarchy")

  @@unique([organizationId, id])
  @@unique([organizationId, accountCode])
  @@index([organizationId, accountType])
  @@index([organizationId, isActive])
  @@index([parentAccountId])
}

model FiscalYear {
  id              String             @id @default(cuid())
  organizationId  String
  name            String
  startDate       DateTime           @db.Date
  endDate         DateTime           @db.Date
  isClosed        Boolean            @default(false)
  createdAt       DateTime           @default(now())
  updatedAt       DateTime           @updatedAt

  organization Organization       @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  periods      AccountingPeriod[]

  @@unique([organizationId, id])
  @@unique([organizationId, name])
  @@index([organizationId, startDate, endDate])
}

model AccountingPeriod {
  id              String                 @id @default(cuid())
  organizationId  String
  fiscalYearId    String
  periodNumber    Int
  name            String
  startDate       DateTime               @db.Date
  endDate         DateTime               @db.Date
  status          AccountingPeriodStatus @default(OPEN)
  closedAt        DateTime?
  closedById      String?
  lockedAt        DateTime?
  lockedById      String?
  createdAt       DateTime               @default(now())
  updatedAt       DateTime               @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  fiscalYear   FiscalYear   @relation(fields: [organizationId, fiscalYearId], references: [organizationId, id], onDelete: Cascade)
  closedBy     User?        @relation("PeriodClosedBy", fields: [closedById], references: [id], onDelete: SetNull)
  lockedBy     User?        @relation("PeriodLockedBy", fields: [lockedById], references: [id], onDelete: SetNull)

  @@unique([organizationId, id])
  @@unique([organizationId, fiscalYearId, periodNumber])
  @@index([organizationId, status])
  @@index([organizationId, startDate, endDate])
}

model GeneralLedgerSetting {
  id                       String                   @id @default(cuid())
  organizationId           String                   @unique
  baseCurrency             String                   @default("INR")
  fiscalYearStartMonth     Int                      @default(4)
  revenueRecognitionPolicy RevenueRecognitionPolicy @default(RECOGNIZE_ON_INVOICE)
  gstOnAdvancesEnabled     Boolean                  @default(false)
  autoPostInvoices         Boolean                  @default(true)
  autoPostPayments         Boolean                  @default(true)
  autoPostExpenses         Boolean                  @default(true)
  requireMakerChecker      Boolean                  @default(false)
  makerCheckerThreshold    Decimal?                 @db.Decimal(15, 2)
  createdAt                DateTime                 @default(now())
  updatedAt                DateTime                 @updatedAt

  organization Organization @relation(fields: [organizationId], references: [id], onDelete: Cascade)
}
```

### 2.3 Relations Added to Existing Models

- In `model Organization`:
  ```prisma
  accounts              Account[]
  fiscalYears           FiscalYear[]
  accountingPeriods     AccountingPeriod[]
  generalLedgerSetting  GeneralLedgerSetting?
  ```
- In `model User`:
  ```prisma
  closedPeriods  AccountingPeriod[] @relation("PeriodClosedBy")
  lockedPeriods  AccountingPeriod[] @relation("PeriodLockedBy")
  ```

---

## 3. PostgreSQL Schema Verification Results from `zyoris_test_stage9b_disposable`

The DDL migration was executed directly against `postgresql://test:****@localhost:5433/zyoris_test_stage9b_disposable`.  
Inspection of `information_schema.tables`, `pg_constraint`, and `pg_indexes` confirms exact match:

### 3.1 Tables Verified in Disposable Database

| Table Name | Column Count | Primary Key | Owner |
|---|:---:|:---:|:---:|
| `Account` | 13 | `Account_pkey` (`id`) | `test` |
| `FiscalYear` | 8 | `FiscalYear_pkey` (`id`) | `test` |
| `AccountingPeriod` | 14 | `AccountingPeriod_pkey` (`id`) | `test` |
| `GeneralLedgerSetting` | 13 | `GeneralLedgerSetting_pkey` (`id`) | `test` |

### 3.2 Constraints Verified (12 Total)

1. `Account_pkey`: `PRIMARY KEY (id)`
2. `Account_organizationId_fkey`: `FOREIGN KEY ("organizationId") REFERENCES "Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE`
3. `Account_organizationId_parentAccountId_fkey`: `FOREIGN KEY ("organizationId", "parentAccountId") REFERENCES "Account"("organizationId", id) ON UPDATE CASCADE ON DELETE RESTRICT`
4. `FiscalYear_pkey`: `PRIMARY KEY (id)`
5. `FiscalYear_organizationId_fkey`: `FOREIGN KEY ("organizationId") REFERENCES "Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE`
6. `AccountingPeriod_pkey`: `PRIMARY KEY (id)`
7. `AccountingPeriod_organizationId_fkey`: `FOREIGN KEY ("organizationId") REFERENCES "Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE`
8. `AccountingPeriod_organizationId_fiscalYearId_fkey`: `FOREIGN KEY ("organizationId", "fiscalYearId") REFERENCES "FiscalYear"("organizationId", id) ON UPDATE CASCADE ON DELETE CASCADE`
9. `AccountingPeriod_closedById_fkey`: `FOREIGN KEY ("closedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`
10. `AccountingPeriod_lockedById_fkey`: `FOREIGN KEY ("lockedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`
11. `GeneralLedgerSetting_pkey`: `PRIMARY KEY (id)`
12. `GeneralLedgerSetting_organizationId_fkey`: `FOREIGN KEY ("organizationId") REFERENCES "Organization"(id) ON UPDATE CASCADE ON DELETE CASCADE`

### 3.3 Indexes Verified (17 Total)

- `Account`:
  - `Account_organizationId_accountCode_key`: UNIQUE INDEX (`organizationId`, `accountCode`)
  - `Account_organizationId_id_key`: UNIQUE INDEX (`organizationId`, `id`)
  - `Account_organizationId_accountType_idx`: INDEX (`organizationId`, `accountType`)
  - `Account_organizationId_isActive_idx`: INDEX (`organizationId`, `isActive`)
  - `Account_parentAccountId_idx`: INDEX (`parentAccountId`)
- `FiscalYear`:
  - `FiscalYear_organizationId_name_key`: UNIQUE INDEX (`organizationId`, `name`)
  - `FiscalYear_organizationId_id_key`: UNIQUE INDEX (`organizationId`, `id`)
  - `FiscalYear_organizationId_startDate_endDate_idx`: INDEX (`organizationId`, `startDate`, `endDate`)
- `AccountingPeriod`:
  - `AccountingPeriod_organizationId_fiscalYearId_periodNumber_key`: UNIQUE INDEX (`organizationId`, `fiscalYearId`, `periodNumber`)
  - `AccountingPeriod_organizationId_id_key`: UNIQUE INDEX (`organizationId`, `id`)
  - `AccountingPeriod_organizationId_status_idx`: INDEX (`organizationId`, `status`)
  - `AccountingPeriod_organizationId_startDate_endDate_idx`: INDEX (`organizationId`, `startDate`, `endDate`)
- `GeneralLedgerSetting`:
  - `GeneralLedgerSetting_organizationId_key`: UNIQUE INDEX (`organizationId`)

---

## 4. Evidence of 34 Chart of Accounts Template Matching Stage 9A v2.2

The implementation in `src/services/finance/account.service.ts` (`STANDARD_COA_TEMPLATE`) was verified against the approved Stage 9A v2.2 Architecture specification (`stage-9a-general-ledger-architecture.md` Section 4.3). All 34 master entries match exactly:

| Code | Account Name | Type | Sub-Type | Normal Balance | System | Description / Purpose |
|:---:|:---|:---:|:---|:---:|:---:|:---|
| **1010** | Cash on Hand | ASSET | CashAndCashEquivalents | DEBIT | No | Physical petty cash funds |
| **1020** | Operating Bank Account | ASSET | CashAndCashEquivalents | DEBIT | **Yes** | Primary business bank account |
| **1030** | Undeposited / Gateway Clearing | ASSET | CashAndCashEquivalents | DEBIT | **Yes** | Funds held by Razorpay awaiting bank payout |
| **1100** | Accounts Receivable (A/R) | ASSET | AccountsReceivable | DEBIT | **Yes** | Legitimate customer receivables from invoices |
| **1200** | Prepaid Expenses | ASSET | OtherCurrentAssets | DEBIT | No | Prepayments for software, rent, insurance |
| **1310** | Input CGST Receivable (ITC) | ASSET | TaxAsset | DEBIT | **Yes** | Central GST input credit from vendor bills |
| **1320** | Input SGST Receivable (ITC) | ASSET | TaxAsset | DEBIT | **Yes** | State GST input credit from vendor bills |
| **1330** | Input IGST Receivable (ITC) | ASSET | TaxAsset | DEBIT | **Yes** | Integrated GST input credit from inter-state bills |
| **1500** | Office Equipment & Computers | ASSET | FixedAssets | DEBIT | No | Capitalized hardware assets |
| **1590** | Accumulated Depreciation | ASSET | ContraAsset | **CREDIT** | No | Cumulative fixed asset depreciation (contra-asset) |
| **2000** | Accounts Payable (A/P) | LIABILITY | AccountsPayable | CREDIT | **Yes** | Outstanding liabilities to vendors |
| **2050** | Employee Reimbursements Payable | LIABILITY | AccountsPayable | CREDIT | **Yes** | Approved unpaid employee claims |
| **2100** | Net Salaries Payable | LIABILITY | PayrollLiabilities | CREDIT | **Yes** | Net wages payable to staff |
| **2110** | Customer Advances Liability | LIABILITY | CustomerLiabilities | CREDIT | **Yes** | Unearned cash received before invoice issuance |
| **2150** | Customer Refund Payable | LIABILITY | CustomerLiabilities | CREDIT | **Yes** | Approved refunds pending bank disbursement |
| **2210** | Output CGST Payable | LIABILITY | TaxPayable | CREDIT | **Yes** | Central GST liability on intra-state sales |
| **2220** | Output SGST Payable | LIABILITY | TaxPayable | CREDIT | **Yes** | State GST liability on intra-state sales |
| **2230** | Output IGST Payable | LIABILITY | TaxPayable | CREDIT | **Yes** | Integrated GST liability on inter-state sales |
| **2250** | Employee TDS / Tax Withheld | LIABILITY | TaxPayable | CREDIT | No | Income tax deducted at source from salaries |
| **2300** | Deferred / Unearned Revenue | LIABILITY | DeferredRevenue | CREDIT | **Yes** | Billed revenue for services not yet delivered |
| **3000** | Share Capital / Owner's Capital | EQUITY | Equity | CREDIT | No | Contributed equity capital |
| **3100** | Retained Earnings | EQUITY | RetainedEarnings | CREDIT | **Yes** | Cumulative historical profits / losses |
| **3900** | Opening Balance Equity | EQUITY | Equity | CREDIT | **Yes** | Balancing account for verified cutover entries |
| **3999** | Unreconciled Opening Suspense | EQUITY | Suspense | CREDIT | **Yes** | Audit suspense account for unverified variances |
| **4000** | General Service Revenue | REVENUE | OperatingRevenue | CREDIT | **Yes** | Earned revenue upon service satisfaction |
| **4100** | Consulting Income | REVENUE | OperatingRevenue | CREDIT | No | Professional advisory fees |
| **4900** | Trade Discounts Granted | REVENUE | ContraRevenue | **DEBIT** | No | Contractual price discounts (contra-revenue) |
| **4950** | Sales Returns & Allowances | REVENUE | ContraRevenue | **DEBIT** | **Yes** | Reductions from credit notes & refunds |
| **5000** | Cost of Goods Sold (COGS) | EXPENSE | CostOfGoodsSold | DEBIT | No | Direct delivery / production costs |
| **6010** | Salaries & Wages Expense | EXPENSE | PayrollExpense | DEBIT | **Yes** | Gross employee salary expense |
| **6100** | Travel & Conveyance | EXPENSE | OperatingExpense | DEBIT | No | Staff travel reimbursement expenses |
| **6200** | Office Supplies & Utilities | EXPENSE | OperatingExpense | DEBIT | No | Electricity, internet, office consumables |
| **6300** | Marketing & Advertising | EXPENSE | OperatingExpense | DEBIT | No | Lead generation and advertising |
| **6900** | Payment Gateway Fees | EXPENSE | OperatingExpense | DEBIT | **Yes** | Razorpay processing fees and gateway costs |

---

## 5. Composite Tenant Isolation & Foreign-Key Verification

### 5.1 Account Self-Hierarchy Isolation
```sql
ALTER TABLE "Account" ADD CONSTRAINT "Account_organizationId_parentAccountId_fkey" 
FOREIGN KEY ("organizationId", "parentAccountId") 
REFERENCES "Account"("organizationId", "id") 
ON DELETE RESTRICT ON UPDATE CASCADE;
```
- **Guarantee**: A parent account record in PostgreSQL can **only** be referenced if `Account.organizationId` matches `parentAccount.organizationId`.
- **Database Enforced**: Even if an application bug omitted tenant filtering, PostgreSQL rejects cross-tenant parent account linking with constraint violation `23503`.

### 5.2 Accounting Period to Fiscal Year Isolation
```sql
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_organizationId_fiscalYearId_fkey" 
FOREIGN KEY ("organizationId", "fiscalYearId") 
REFERENCES "FiscalYear"("organizationId", "id") 
ON DELETE CASCADE ON UPDATE CASCADE;
```
- **Guarantee**: An `AccountingPeriod` cannot point to a `FiscalYear` belonging to another organization.
- **Database Enforced**: Cross-tenant period attachments are structurally impossible.

### 5.3 Per-Tenant Code Uniqueness
```sql
CREATE UNIQUE INDEX "Account_organizationId_accountCode_key" ON "Account"("organizationId", "accountCode");
CREATE UNIQUE INDEX "FiscalYear_organizationId_name_key" ON "FiscalYear"("organizationId", "name");
CREATE UNIQUE INDEX "AccountingPeriod_organizationId_fiscalYearId_periodNumber_key" ON "AccountingPeriod"("organizationId", "fiscalYearId", "periodNumber");
```
- **Guarantee**: Account code `1020` can exist simultaneously in Tenant A and Tenant B, but duplicate `1020` inside Tenant A is rejected by unique index.

---

## 6. Fiscal Year & Accounting Period Boundary Validation

### 6.1 Date Boundary Enforcement
- **Start/End Validation**: `FiscalYearService` verifies `startDate < endDate`. Inverted dates (e.g. `startDate = 2026-04-01`, `endDate = 2026-03-31`) are rejected with `400 Bad Request`.
- **Period Boundary Check**: `AccountingPeriodService.createPeriod` enforces that `period.startDate >= fiscalYear.startDate` and `period.endDate <= fiscalYear.endDate`. Dates outside the fiscal year boundaries are rejected.

### 6.2 Overlap Interval Prevention
- Implemented using interval overlap logic:
  $$\text{Overlap} \iff (\text{Start}_A \le \text{End}_B) \land (\text{End}_A \ge \text{Start}_B)$$
- Evaluated both at Fiscal Year level (`FiscalYearService`) and Accounting Period level (`AccountingPeriodService`).
- Overlapping fiscal years within the same organization are rejected with `409 Conflict`.
- Identical date ranges across **different** organizations are allowed and isolated.

### 6.3 Leap Year & Calendar Math
- Periods are generated using UTC month end math:
  `const pEnd = new Date(Date.UTC(curYear, curMonth + 1, 0))`
- **Verified Behavior**:
  - February 2024 (Leap Year): Resolves cleanly to `2024-02-29`
  - February 2027 (Non-Leap Year): Resolves cleanly to `2027-02-28`
  - February 2028 (Leap Year): Resolves cleanly to `2028-02-29`
- Avoids daylight savings or local timezone date drift by anchoring strictly in UTC.

---

## 7. Confirmation of Historical Migration & Data Immutability

1. **Existing Tables Unchanged**:
   - 0 existing tables were dropped.
   - 0 existing columns were modified or dropped.
   - All 193 existing tables in `zyoris_test` retain their exact schema.
2. **Historical Migrations Untouched**:
   - `git status` verifies that zero previous migration files in `prisma/migrations/` were modified for Stage 9B.
   - The Stage 9B migration file (`20261130000000_stage_9b_general_ledger_foundation`) is completely new and 100% additive.

---

## 8. Exact Database Identity & Migration Status

| Attribute | Disposable Database (Gate A Target) | Persistent Database (Gate B Target) |
|---|---|---|
| **Database Name** | `zyoris_test_stage9b_disposable` | `zyoris_test` |
| **Host & Port** | `localhost:5433` | `localhost:5433` |
| **Role / User** | `test` | `test` |
| **Stage 9B Migration Status** | **APPLIED & VERIFIED** | **NOT APPLIED (0% Touched)** |
| **General Ledger Tables** | 4 Tables Present (`Account`, `FiscalYear`, `AccountingPeriod`, `GeneralLedgerSetting`) | **0 GL Tables (Unmodified)** |
| **Constraints / Indexes** | 12 Constraints, 17 Indexes Present | **Unmodified** |
| **Data Protection** | Can be dropped/recreated at any time | **Protected by verified backup** |

---

## 9. Backup Integrity Evidence

- **Backup Type**: PostgreSQL Custom Format (`.dump`) via `pg_dump --format=c`
- **Backup File Path**: `D:\Development\Project\work\backups\pre_stage9b_backup_20261130_192045.dump`
- **File Size**: `699,690 bytes`
- **Cryptographic SHA-256**:
  ```
  0C6FD1BEDE674A696BF1B5F5612BD6AAFEBA32D1D341D3557DC54EF40522F3D5
  ```
- **Restore Verification**:
  - Dump was restored into `zyoris_test_stage9b_disposable` using `pg_restore`.
  - Processed all 1,682 TOC entries with 0 errors.
  - Verified identical row counts across core tables (`User`, `Organization`, `Invoice`, `Payment`, `AuditLog`).

---

## 10. Remaining Risks & Deviations from Stage 9A v2.2

### 10.1 Deviations from Stage 9A v2.2
- **Zero Deviations**: All schema definitions, normal balance polarities, 34 account definitions, and lifecycle states match Stage 9A v2.2 specifications.

### 10.2 Architectural Boundaries & Deferred Scope
1. **Journal Posting Engine (Stage 9C)**:
   - `JournalEntry`, `JournalLine`, and transactional posting triggers are intentionally deferred to Stage 9C as designed.
   - No journal lines can be created yet; Stage 9B provides the structural chart, periods, and settings required for posting.
2. **Double-Entry Validation Engine (Stage 9C)**:
   - Debit = Credit balance enforcement and period-lock validations for financial transactions belong to Stage 9C.
3. **Migration History Note on `zyoris_test`**:
   - The historical local test database `zyoris_test` contains 5 historical migration records from earlier stages that were squashed on disk. When applying to `zyoris_test`, `prisma migrate deploy` should be applied, or if Prisma flags disk discrepancy, applied using standard transactional DDL via `psql` and logged in `_prisma_migrations`.

---

## 11. Approval Request for Gate B

Stage 9B implementation, compilation, and automated test execution are completely verified:
- **TypeScript**: 0 errors (`tsc --noEmit` exited code 0).
- **Jest Test Suite**: **369 / 369 passing (100%)** across 16 test suites.
- **Gate A Validation**: Successfully executed against `zyoris_test_stage9b_disposable`.

**Awaiting your explicit instruction to proceed with Gate B (applying migration to `zyoris_test`).**
