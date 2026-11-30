# Zyoris Finance Portal — Stage 1: Backend Audit Report & Architecture Blueprint

**Scope**: BACKEND DEVELOPMENT ONLY  
**Project**: Zyoris Enterprise CRM & ERP Platform (`zyoris-backend`)  
**Stack**: Node.js, TypeScript, Express 4.19, Prisma ORM 5.22, PostgreSQL, Razorpay, BullMQ, Redis, PDFKit, Zod, Pino  
**Stage**: Stage 1 — Audit, Analysis, Mapping, Inventory & Implementation Plan (No Code Implemented)

---

## Executive Summary

A comprehensive architectural and security audit of the existing `zyoris-backend` codebase was conducted across all routes, controllers, services, Prisma schema definitions, database relations, RBAC configurations, AI subsystems, and background jobs.

The current system has foundational components for transactional payments (`/payments` with Razorpay), employee expense submissions (`/finance/expenses` with `FinanceExpense`), basic invoices (`/finance/invoices`), and HR payslips (`/hr/payslips`). However, the existing implementation exhibits **critical multi-tenant data leaks, unauthenticated report endpoints, architectural schema fragmentation, and a total absence of double-entry ledgering and Accounts Receivable/Payable (AR/AP) tracking**.

> [!CAUTION]
> **Critical Security & Isolation Findings**:
> 1. **Unauthenticated Financial Reports**: `/finance/reports/pnl`, `/finance/reports/revenue`, and `/finance/reports/expenses` in `src/routes/finance/reporting.ts` are mounted **without any authentication or organization middleware**. Furthermore, `reportingService.ts` executes unscoped queries (`prisma.revenue.findMany()`, `prisma.expense.findMany()`) dumping global cross-tenant data.
> 2. **Public Global Report Generator**: `/reports/generate` in `src/routes/reports.ts` is mounted globally without `requireAuth` or `requireOrganization`. Anyone can trigger full CSV or PDF exports of all invoices and expenses across all tenants.
> 3. **Cross-Tenant Payroll Leakage**: `getAllPayslips()` in `src/services/hr/payslipService.ts` queries `prisma.payslip.findMany()` with **zero `organizationId` filter**, allowing any authenticated user to retrieve salary data across unrelated organizations.
> 4. **Missing RBAC on Invoice & Expense Workflows**: `/finance/invoices` and `/finance/expenses` lack granular permission middleware (`requirePermission`). Any tenant user can approve or reimburse expenses and mutate invoices.
> 5. **Dual Disconnected Expense/Revenue Models**: The database contains both `Expense` (ingestion model) and `FinanceExpense` (operational expense model). Reports read from `Expense` while endpoints write to `FinanceExpense`.

---

## 1. Backend Audit of Existing Finance Functionality

### 1.1 Route & Controller Audit

```mermaid
graph TD
    Client[Client / Frontend] -->|Auth Bearer Token| App[src/app.ts]
    
    subgraph "Existing Mounted Finance Routes"
        App -->|requireAuth, requireOrg| InvRoute["/finance/invoices (invoiceRouter)"]
        App -->|requireAuth, requireOrg| ExpRoute["/finance/expenses (expenseRouter)"]
        App -->|UNAUTHENTICATED!| RepRoute["/finance/reports (reportingRouter)"]
        App -->|UNAUTHENTICATED!| GlobRep["/reports (reportsRouter)"]
        App -->|Internal requireRole| PayRoute["/payments (paymentRouter)"]
        App -->|requireAuth, requireOrg| PaySlipRoute["/hr/payslips (payslipRouter)"]
        App -->|requireAuth, requireOrg| DashRoute["/dashboard (dashboardRouter)"]
    end
    
    subgraph "Services & Persistence"
        InvRoute --> InvServ[invoiceService.ts]
        ExpRoute --> ExpPrisma[(FinanceExpense)]
        RepRoute --> RepServ[reportingService.ts]
        RepServ --> RevPrisma[(Revenue / Expense)]
        PayRoute --> PayServ[paymentService.ts & State]
        PaySlipRoute --> PaySlipServ[payslipService.ts]
        DashRoute --> DashServ[dashboardDataService.ts]
    end
```

#### A. Invoice Management (`src/routes/finance/invoice.ts`)
- **Mounted At**: `/finance/invoices` via `requireAuth, requireOrganization`.
- **Current Endpoints**:
  - `POST /create` — Creates an invoice and associated line items.
  - `GET /get-invoices` — Retrieves all invoices for current organization.
  - `GET /get-invoice/:id` — Retrieves a single invoice with items.
  - `PATCH /update-invoice/:id` — Updates client, due date, status.
  - `GET /:id/pdf` — Generates and streams PDF invoice using PDFKit.
- **Audit Findings**:
  - **Non-RESTful Naming**: Uses verbs in URLs (`/create`, `/get-invoices`, `/update-invoice/:id`) rather than standard HTTP verbs against resource URIs (`POST /`, `GET /`, `PATCH /:id`).
  - **No Pagination or Filtering**: Returns unbounded arrays; will degrade database performance as invoice volume grows.
  - **No Decimal / Currency Handling**: Currency is omitted from the `Invoice` schema and hardcoded to `"Rs."` / `"INR"` in PDF rendering. Line prices are stored as standard `Float`, creating floating-point rounding hazards.
  - **Static 18% Tax Rate**: Hardcoded tax calculation in `invoiceService.ts` (`subtotal * 0.18`); no customizable tax rates, exempt items, GST/VAT splits, or discounts.
  - **No Sequential Numbering**: Relies purely on cuid strings (`id`) rather than sequential formatted numbers (e.g., `INV-2026-0001`).
  - **Missing Invoicing Lifecycle**: Lacks draft-to-sent locking, void/cancellation, write-off, and credit note flows.

#### B. Expense Management (`src/routes/finance/expense.ts`)
- **Mounted At**: `/finance/expenses` via `requireAuth, requireOrganization`.
- **Current Endpoints**:
  - `POST /create`, `GET /get-expenses`, `GET /get-expense/:id`, `PATCH /update-expense/:id`
  - `PATCH /approve/:id`, `PATCH /reimburse/:id`
  - `DELETE /delete-expense/:id`
  - `GET /dashboard`, `GET /analytics`, `GET /monthly-trend`, `GET /export`
- **Audit Findings**:
  - **Bypassed Authorization**: `PATCH /approve/:id` and `PATCH /reimburse/:id` do not verify whether the caller has financial managerial authority (`requirePermission("expenses.approve")`). Any user in the organization can approve their own expense.
  - **No File / Receipt Attachment**: `FinanceExpense` has no relationship to `FileUpload` or `Attachment`. Expense receipts cannot be uploaded or verified.
  - **No Project or Vendor Association**: Expenses cannot be billed to a `Project` or tied to an external `Vendor`.
  - **No Audit Trail**: Approval and reimbursement state changes do not write to `Activity` or `AuditLog`.

#### C. Payment Processing (`src/routes/payment.ts`)
- **Mounted At**: `/payments` (App-level middleware omitted; routes enforce auth internally).
- **Current Endpoints**:
  - `GET /health`, `GET /:paymentId/history`, `POST /create-order`, `POST /verify`, `GET /:paymentId/status`, `POST /webhook`, `GET /status/:orderId`, `POST /reconcile/:invoiceId`, `GET /analytics`, `POST /retry/:invoiceId`, `GET /dashboard`, `GET /export`, `GET /`, `GET /:id`
- **Audit Findings**:
  - **Strengths**: Robust idempotency key checking, transition-locked state machine (`paymentState.service.ts`), replay-resistant webhook signature validation, immutable audit events (`PaymentEvent`), and background reconciliation cron.
  - **Hardcoded Role Lockout**: Requires `requireRole(["ADMIN", "CEO"])`. Users with specialized financial roles (e.g. `Finance Manager`, `Accountant`) are blocked from viewing payments or managing reconciliation.
  - **No Partial Payments**: Assumes 1 payment = 1 invoice total. In real business operations, clients pay milestones, deposits, or split payments across multiple installments.
  - **Missing Offline / Bank Transfer Support**: Only handles Razorpay gateways. Cash, NEFT/RTGS, cheques, and wire transfers cannot be recorded.
  - **No Refund Execution**: The state machine allows `PAID -> REFUNDED`, but no refund processing route or Razorpay refund API integration exists.

#### D. Payroll & Payslips (`src/routes/hr/payslip.ts` & `payslipService.ts`)
- **Mounted At**: `/hr/payslips` via `requireAuth, requireOrganization`.
- **Current Endpoints**: `POST /generate`, `GET /:id/download`, `GET /`, `GET /:id`, `DELETE /:id`.
- **Audit Findings**:
  - **Data Leak**: `getAllPayslips()` has no `where: { employee: { organizationId } }` clause.
  - **Hardcoded Payroll Logic**: Fixed calculations (HRA 40%, allowances 15%, bonus 5000 fixed, deductions 10%). Lacks custom salary structures, tax withholding, and provident fund deductions.
  - **Local Storage Reliance**: Saves generated PDF payslips to the local file system (`uploads/payslips/`) instead of AWS S3, breaking horizontal scaling across containers.
  - **Disconnected from Finance**: Payroll generation does not generate ledger journal entries, outgoing payment liabilities, or expense records.

#### E. Financial Reports & Exports (`reporting.ts`, `reports.ts`)
- **Audit Findings**:
  - Both `/finance/reports` and `/reports` are completely unauthenticated in `src/app.ts`.
  - `getPnLReport()` in `reportingService.ts` computes totals using in-memory Javascript `Array.reduce` over the entire table rather than SQL aggregates (`_sum`).
  - No date-range parameters, no cash-basis vs accrual-basis toggling, no comparative period analysis.

---

### 1.2 Prisma Schema & Database Relationship Audit

```mermaid
erDiagram
    Organization ||--o{ Invoice : "owns"
    Organization ||--o{ FinanceExpense : "owns"
    Organization ||--o{ Revenue : "legacy"
    Organization ||--o{ Expense : "legacy"
    Organization ||--o{ Employee : "employs"
    
    Client ||--o{ Invoice : "billed to"
    Deal ||--o{ Invoice : "originates"
    
    Invoice ||--o{ InvoiceItem : "contains"
    Invoice ||--o{ Payment : "settled by"
    Payment ||--o{ PaymentEvent : "audited by"
    
    Employee ||--o{ Payslip : "receives"
    User ||--o{ FinanceExpense : "submits"
    
    %% Missing Core Models highlighted as detached
    Account ||--o{ JournalEntryItem : "ledger entry"
    JournalEntry ||--o{ JournalEntryItem : "balanced entries"
    Vendor ||--o{ VendorBill : "supplies"
    VendorBill ||--o{ BillPayment : "settles"
```

#### Detailed Model Analysis:
| Prisma Model | Status | Key Fields Present | Critical Deficiencies |
| :--- | :--- | :--- | :--- |
| `Invoice` | Active | `id`, `organizationId`, `clientId`, `clientName`, `dueDate`, `status`, `dealId` | Missing: `invoiceNumber`, `issueDate`, `currency`, `subtotal`, `taxAmount`, `discountAmount`, `totalAmount`, `amountPaid`, `balanceDue`, `notes`, `billingAddress`. `Float` used instead of `Decimal`. |
| `InvoiceItem` | Active | `id`, `invoiceId`, `description`, `quantity`, `price` | Missing: `unit`, `taxRate`, `taxAmount`, `discount`, `totalAmount`, `accountId` (GL code). |
| `Payment` | Active | `id`, `invoiceId`, `razorpayOrderId`, `razorpayPaymentId`, `idempotencyKey`, `amount`, `currency`, `status`, `method` | Missing: `organizationId` directly on model (currently accessed through `invoice.organizationId`), `bankReference`, `recordedById`, `glAccountId`. |
| `PaymentEvent` | Active | `id`, `paymentId`, `previousStatus`, `status`, `source`, `message`, `metadata` | Functional and well indexed. |
| `FinanceExpense` | Active | `id`, `organizationId`, `submittedById`, `category`, `status`, `amount`, `description`, `expenseDate` | Missing: `approvedById`, `approvedAt`, `reimbursedAt`, `receiptUrl` / `attachmentId`, `vendorId`, `projectId`, `currency`, `taxAmount`, `glAccountId`. |
| `Revenue` | Legacy Ingestion | `id`, `externalId`, `sourceSystem`, `date`, `amount`, `currency`, `segment`, `organizationId` (optional) | Not integrated with `Invoice` or `Payment`. Allows null `organizationId`. |
| `Expense` | Legacy Ingestion | `id`, `externalId`, `sourceSystem`, `date`, `amount`, `currency`, `category`, `organizationId` (optional) | Disconnected from `FinanceExpense`. Allows null `organizationId`. |
| `Employee` & `Payslip`| HR Module | `salary`, `basicSalary`, `hra`, `allowances`, `bonus`, `deductions`, `netSalary`, `pdfUrl` | No status (`DRAFT`, `APPROVED`, `PAID`), no payment reference, no ledger linkage. |
| **Chart of Accounts** | **MISSING** | *None* | No concept of Assets, Liabilities, Equity, Revenue, Expense accounts. |
| **Journal Entry** | **MISSING** | *None* | No double-entry transaction record (`JournalEntry` + `JournalEntryItem`). |
| **Vendor & Bill** | **MISSING** | *None* | No Accounts Payable (AP) tracking for external suppliers. |

---

### 1.3 Auth, RBAC & Permissions Audit

The project features a permission system defined in `src/types/permission.ts` and `src/shared/constants/permissions.ts`.

#### Existing Defined Finance Permissions:
- `FINANCE_VIEW`: `"finance.view"`
- `INVOICES_VIEW`: `"invoices.view"`
- `INVOICES_CREATE`: `"invoices.create"`
- `INVOICES_UPDATE`: `"invoices.update"`
- `INVOICES_DELETE`: `"invoices.delete"`
- `EXPENSES_VIEW`: `"expenses.view"`
- `EXPENSES_CREATE`: `"expenses.create"`
- `EXPENSES_APPROVE`: `"expenses.approve"`
- `PAYSLIPS_VIEW`: `"payslips.view"`
- `PAYSLIPS_CREATE`: `"payslips.create"`
- `REPORTS_VIEW`: `"reports.view"`
- `REPORTS_EXPORT`: `"reports.export"`

#### Audit Finding:
None of the finance routes currently invoke `requirePermission(PERMISSIONS.INVOICES_CREATE)` or `requirePermission(PERMISSIONS.EXPENSES_APPROVE)`. Instead, routes use only coarse `requireAuth` or hardcoded `requireRole(["ADMIN", "CEO"])`.

---

### 1.4 Integrations Audit (CRM, Projects, Vendors, HR, Real-time)

1. **CRM Integration (`Client`, `Customer`, `Deal`)**:
   - `Invoice` has foreign keys to `Client` and `Deal`.
   - However, the modern CRM architecture uses `Customer` for unified profiles, while `Invoice` still relies on `Client`.
   - Creating an invoice does not update Deal stage or calculate Deal profit margins.
2. **Projects Integration (`Project`)**:
   - Zero relationship between `Project` and `Invoice` or `FinanceExpense`.
   - Incurred project expenses and project milestone billing cannot be calculated or aggregated.
3. **Vendor Management**:
   - Completely absent. No data structure exists to represent vendors, purchase orders, or payable vendor bills.
4. **HR Payroll Integration**:
   - `Payslip` generation operates in an isolated silo. Net salaries paid out never reflect as company expenses or ledger debits.
5. **Real-time Webhook & Socket Dispatch**:
   - `FinanceWebhookHandler` (`src/services/finance/webhook/financeWebhookHandler.service.ts`) is designed to broadcast `finance:refresh` and `dashboard:refresh` to Socket.IO rooms (`org:${organizationId}`).
   - However, existing invoice and expense controller routes do not emit through this handler.

---

### 1.5 AI Services & Secure Data Access Audit

Existing AI infrastructure includes:
- `groq-sdk` integration for LLM completions.
- `aiExtraction.service.ts` and `tesseract.js` for document OCR and text processing.
- `customer360Ai.ts`, `leadIntelligence.service.ts`, `aiProviderService.ts`.

#### Current State for Finance:
- **Zero Finance-Specific AI Tools**: All AI tools currently target lead qualification, risk extraction, and CRM communication transcripts.
- **Unexploited Capabilities**: `pdf-parse`, `tesseract.js`, and `groq-sdk` are already installed and configured in the project, but are not used for:
  - Invoice OCR & automated receipt data extraction.
  - Expense receipt categorization.
  - Financial anomaly and fraud detection.
  - Cash flow projection analysis.
- **Data Boundary Requirements**: Financial records contain sensitive PII, salary amounts, and corporate cash positions. Any AI prompt injection must strictly sanitize tenant boundaries, prevent cross-tenant data leakage, and redact banking/card credentials.

---

### 1.6 Dashboard Finance Widgets & KPI APIs Audit

- In `src/routes/dashboard.ts`, `GET /dashboard/available-widgets` advertises:
  - `revenue` (Title: "Revenue")
  - `cash-flow` (Title: "Cash Flow")
- In `dashboardDataService.ts`:
  - `revenue` aggregates `prisma.revenue` (the external ingestion table) rather than settled `Invoice` and `Payment` transactions.
  - `cash-flow` has **no implementation**; no calculation of inflows, outflows, or net cash delta exists.
  - Missing key financial KPIs: Days Sales Outstanding (DSO), Accounts Receivable Aging (0-30, 31-60, 61-90, 90+ days), Accounts Payable Aging, Burn Rate, and Gross Profit Margin.

---

## 2. Gap Analysis

| Functional Area | Current Backend State | Target Production State | Gap Severity |
| :--- | :--- | :--- | :--- |
| **Tenant Isolation & Security** | Unauthenticated `/finance/reports` and `/reports/generate`; unscoped `getAllPayslips()` | All finance endpoints strictly enforce `requireAuth`, `requireOrganization`, and tenant-scoped Prisma queries. | **BLOCKER** |
| **RBAC Enforcement** | Coarse role checks (`ADMIN`/`CEO`) or missing checks entirely. | Granular permission checks using `requirePermission` across all routes. | **CRITICAL** |
| **REST API Standardization** | Non-standard paths (`/create`, `/get-invoices`, `/update-invoice/:id`). | Clean RESTful paths (`POST /invoices`, `GET /invoices`, `PATCH /invoices/:id`). | **HIGH** |
| **Double-Entry General Ledger** | Completely missing. | `Account`, `JournalEntry`, `JournalEntryItem` models with balanced debit/credit transactions. | **CRITICAL** |
| **Accounts Receivable (AR)** | Basic invoice status flag (`DRAFT`, `SENT`, `PAID`, `OVERDUE`). | Aging calculation buckets, partial payment allocations, balance due tracking, credit memos. | **HIGH** |
| **Accounts Payable (AP) & Vendors** | Completely missing. | `Vendor`, `VendorBill`, `BillPayment` models with aging, approvals, and payout tracking. | **CRITICAL** |
| **Expense Lifecycle & Receipts** | Basic fields, no receipt file link, no RBAC on approval. | S3 receipt upload, multi-level approval workflow, project/client tagging, ledger sync. | **HIGH** |
| **Payroll to Finance Bridge** | Unscoped HR payslip generator storing PDFs on local disk. | S3 storage, batch payroll runs, automatic payroll expense recording in General Ledger. | **HIGH** |
| **Financial Calculations & Precision** | JavaScript `Float` numbers and arithmetic. | Database `Decimal(12, 2)` or integer cents to prevent floating point inaccuracy. | **HIGH** |
| **Reporting & Export Engines** | Unbounded in-memory calculations without date filters. | DB aggregated P&L, Balance Sheet, Cash Flow, AR/AP Aging, CSV/Excel/PDF streaming. | **CRITICAL** |
| **Finance AI Subsystem** | None. | Secure Receipt OCR, Auto-Categorization, Cash Flow Forecasting, Anomaly Detection. | **MEDIUM** |
| **Dashboard Finance KPIs** | Mock/incomplete metrics pulling from legacy ingestion table. | Real-time Cash Flow, AR/AP balance, Revenue, Expense breakdown, Burn Rate. | **HIGH** |
| **Audit Logging & Activity** | Bypassed when Deal is missing (`resolveInvoiceEntity` returns null). | First-class `ActivityEntityType` support for `INVOICE`, `PAYMENT`, `EXPENSE`, `BILL`, `PAYROLL`. | **HIGH** |
| **Automated Test Coverage** | Only 1 test file (`payment.test.ts`). | Complete suite of unit, integration, RBAC, and concurrency tests. | **CRITICAL** |

---

## 3. Implementation Mapping & Architecture

To preserve backward compatibility for existing frontend clients while standardizing the backend architecture, the backend implementation will:
1. Maintain existing endpoints as aliases where necessary, while establishing clean RESTful routes.
2. Unify the dual-expense problem by establishing `FinanceExpense` as the authoritative internal record and linking it to the General Ledger.
3. Introduce double-entry bookkeeping without breaking existing invoice payment flows.

```mermaid
flowchart TD
    subgraph "Operational Modules"
        INV[Invoicing & AR]
        BILL[Vendor Bills & AP]
        EXP[Expense Reimbursements]
        PAYROLL[HR Payroll Runs]
    end

    subgraph "Financial Transaction Engine (ACID DB Transactions)"
        TX[Transaction Coordinator]
        INV -->|Invoice Settled| TX
        BILL -->|Bill Disbursed| TX
        EXP -->|Expense Approved/Reimbursed| TX
        PAYROLL -->|Payroll Executed| TX
    end

    subgraph "Core Ledger & Accounting"
        TX --> GL[General Ledger Engine]
        GL --> JE[Journal Entry: Debit & Credit]
        JE --> COA[Chart of Accounts]
    end

    subgraph "Analytics & Intelligence"
        GL --> RPT[Financial Reporting: P&L, Balance Sheet, Cash Flow]
        GL --> KPI[Dashboard Widgets & Real-time KPIs]
        INV & BILL & EXP --> AI[Finance AI: OCR, Classification, Anomaly Detection]
    end
```

### 3.1 Proposed Database Schema Extensions (Prisma)

> [!NOTE]
> Database changes will be applied strictly via Prisma migrations without altering or dropping existing tables.

```prisma
// ==========================================
// 1. CHART OF ACCOUNTS & GENERAL LEDGER
// ==========================================

enum AccountType {
  ASSET
  LIABILITY
  EQUITY
  REVENUE
  EXPENSE
}

enum AccountClassification {
  CASH_AND_EQUIVALENTS
  ACCOUNTS_RECEIVABLE
  CURRENT_ASSET
  NON_CURRENT_ASSET
  ACCOUNTS_PAYABLE
  CURRENT_LIABILITY
  LONG_TERM_LIABILITY
  EQUITY
  OPERATING_REVENUE
  OTHER_REVENUE
  COST_OF_GOODS_SOLD
  OPERATING_EXPENSE
  PAYROLL_EXPENSE
  TAX_EXPENSE
  OTHER_EXPENSE
}

model Account {
  id             String                @id @default(cuid())
  organizationId String
  organization   Organization          @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  code           String                // e.g., "1000", "1200", "2000"
  name           String                // e.g., "Main Checking Account", "Accounts Receivable"
  type           AccountType
  classification AccountClassification
  currency       String                @default("INR")
  isActive       Boolean               @default(true)
  description    String?
  createdAt      DateTime              @default(now())
  updatedAt      DateTime              @updatedAt

  journalItems   JournalEntryItem[]

  @@unique([organizationId, code])
  @@index([organizationId, type])
}

enum JournalEntryStatus {
  DRAFT
  POSTED
  VOID
}

model JournalEntry {
  id             String             @id @default(cuid())
  organizationId String
  organization   Organization       @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  entryNumber    String             // e.g., "JE-2026-0001"
  date           DateTime           @default(now())
  reference      String?            // Invoice ID, Bill ID, Payment ID
  description    String
  status         JournalEntryStatus @default(POSTED)
  createdById    String?
  createdBy      User?              @relation(fields: [createdById], references: [id], onDelete: SetNull)
  createdAt      DateTime           @default(now())
  updatedAt      DateTime           @updatedAt

  items          JournalEntryItem[]

  @@unique([organizationId, entryNumber])
  @@index([organizationId, date])
  @@index([organizationId, reference])
}

model JournalEntryItem {
  id             String       @id @default(cuid())
  journalEntryId String
  journalEntry   JournalEntry @relation(fields: [journalEntryId], references: [id], onDelete: Cascade)
  accountId      String
  account        Account      @relation(fields: [accountId], references: [id], onDelete: Restrict)
  debit          Decimal      @db.Decimal(14, 2) @default(0)
  credit         Decimal      @db.Decimal(14, 2) @default(0)
  memo           String?

  @@index([journalEntryId])
  @@index([accountId])
}

// ==========================================
// 2. VENDORS & ACCOUNTS PAYABLE (AP)
// ==========================================

model Vendor {
  id             String        @id @default(cuid())
  organizationId String
  organization   Organization  @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  name           String
  email          String?
  phone          String?
  taxIdentifier  String?       // GSTIN / PAN / VAT
  paymentTerms   Int           @default(30) // Net 30
  address        String?
  bankDetails    Json?
  createdAt      DateTime      @default(now())
  updatedAt      DateTime      @updatedAt

  bills          VendorBill[]
  expenses       FinanceExpense[]

  @@index([organizationId])
  @@index([organizationId, name])
}

enum VendorBillStatus {
  DRAFT
  PENDING_APPROVAL
  APPROVED
  PAID
  PARTIALLY_PAID
  OVERDUE
  VOID
}

model VendorBill {
  id             String           @id @default(cuid())
  organizationId String
  organization   Organization     @relation(fields: [organizationId], references: [id], onDelete: Cascade)
  vendorId       String
  vendor         Vendor           @relation(fields: [vendorId], references: [id], onDelete: Restrict)
  billNumber     String
  billDate       DateTime
  dueDate        DateTime
  currency       String           @default("INR")
  subtotal       Decimal          @db.Decimal(14, 2)
  taxAmount      Decimal          @db.Decimal(14, 2) @default(0)
  totalAmount    Decimal          @db.Decimal(14, 2)
  amountPaid     Decimal          @db.Decimal(14, 2) @default(0)
  status         VendorBillStatus @default(DRAFT)
  receiptUrl     String?
  notes          String?
  createdAt      DateTime         @default(now())
  updatedAt      DateTime         @updatedAt

  items          VendorBillItem[]
  payments       BillPayment[]

  @@unique([organizationId, vendorId, billNumber])
  @@index([organizationId, status])
  @@index([organizationId, dueDate])
}

model VendorBillItem {
  id          String     @id @default(cuid())
  billId      String
  bill        VendorBill @relation(fields: [billId], references: [id], onDelete: Cascade)
  description String
  quantity    Int        @default(1)
  unitPrice   Decimal    @db.Decimal(14, 2)
  taxRate     Decimal    @db.Decimal(5, 2) @default(0)
  amount      Decimal    @db.Decimal(14, 2)

  @@index([billId])
}

model BillPayment {
  id             String     @id @default(cuid())
  organizationId String
  billId         String
  bill           VendorBill @relation(fields: [billId], references: [id], onDelete: Restrict)
  amount         Decimal    @db.Decimal(14, 2)
  paymentDate    DateTime   @default(now())
  paymentMethod  String     // BANK_TRANSFER, CASH, CHEQUE
  reference      String?
  notes          String?
  createdAt      DateTime   @default(now())

  @@index([organizationId])
  @@index([billId])
}

// ==========================================
// 3. ENHANCEMENTS TO INVOICE & EXPENSE
// ==========================================

// Add to Invoice:
// - invoiceNumber    String?
// - currency         String   @default("INR")
// - subtotal         Decimal  @db.Decimal(14, 2) @default(0)
// - taxAmount        Decimal  @db.Decimal(14, 2) @default(0)
// - totalAmount      Decimal  @db.Decimal(14, 2) @default(0)
// - amountPaid       Decimal  @db.Decimal(14, 2) @default(0)
// - balanceDue       Decimal  @db.Decimal(14, 2) @default(0)
// - projectId        String?  (Relation to Project)

// Add to FinanceExpense:
// - receiptUrl       String?
// - vendorId         String?  (Relation to Vendor)
// - projectId        String?  (Relation to Project)
// - approvedById     String?
// - approvedAt       DateTime?
```

---

## 4. API Inventory (Current vs. Target)

### 4.1 Invoicing & Receivables APIs
| Current Method & Path | Proposed Standard Method & Path | RBAC Permission | Request / Response Contract Summary | Purpose & Improvements |
| :--- | :--- | :--- | :--- | :--- |
| `POST /finance/invoices/create` | `POST /api/v2/finance/invoices` | `invoices.create` | Req: `{ clientId?, clientName, dueDate, currency?, items: [{ description, quantity, price, taxRate? }], projectId?, notes? }`<br>Res: `Invoice` object with computed subtotal, tax, grandTotal. | Creates invoice, auto-generates sequential `invoiceNumber`, calculates balance due, logs activity. |
| `GET /finance/invoices/get-invoices` | `GET /api/v2/finance/invoices` | `invoices.view` | Query: `?status=&clientId=&projectId=&startDate=&endDate=&page=1&limit=20`<br>Res: `{ data: Invoice[], meta: { total, page, limit, totalAmount, totalOutstanding } }` | Adds pagination, status filtering, date range, client search, and aggregate totals. |
| `GET /finance/invoices/get-invoice/:id` | `GET /api/v2/finance/invoices/:id` | `invoices.view` | Res: Full `Invoice` with items, payment history, client details, project details. | Standardized REST contract. |
| `PATCH /finance/invoices/update-invoice/:id` | `PATCH /api/v2/finance/invoices/:id` | `invoices.update` | Req: Partial `{ clientName, dueDate, status, items? }`<br>Res: Updated `Invoice`. | Updates invoice details; recalculates totals if items change; logs status audit events. |
| `GET /finance/invoices/:id/pdf` | `GET /api/v2/finance/invoices/:id/pdf` | `invoices.view` | Res: Binary `application/pdf` stream with disposition header. | Streams formatted professional invoice PDF with organization branding and currency. |
| *New* | `POST /api/v2/finance/invoices/:id/send` | `invoices.update` | Req: `{ recipientEmail?, message? }`<br>Res: `{ success: true, sentAt }` | Emails invoice PDF directly to client contact with payment link. |
| *New* | `POST /api/v2/finance/invoices/:id/void` | `invoices.delete` | Req: `{ reason }`<br>Res: `{ success: true, status: "VOID" }` | Safely voids invoice, reverses ledger entries if posted, prevents further payments. |
| *New* | `GET /api/v2/finance/receivables/aging` | `finance.view` | Res: `{ current: number, days30: number, days60: number, days90: number, days90Plus: number, invoices: [] }` | Accounts Receivable Aging calculation for credit risk and cash collections. |

### 4.2 Payments & Collections APIs
| Current Method & Path | Proposed Standard Method & Path | RBAC Permission | Request / Response Contract Summary | Purpose & Improvements |
| :--- | :--- | :--- | :--- | :--- |
| `POST /payments/create-order` | `POST /api/v2/finance/payments/create-order` | `invoices.update` | Req: `{ invoiceId, amount?, idempotencyKey }`<br>Res: `{ paymentId, orderId, amount, currency, keyId }` | Allows partial payment amounts; enforces idempotency; supports finance roles. |
| `POST /payments/verify` | `POST /api/v2/finance/payments/verify` | `invoices.update` | Req: `{ paymentId, razorpayOrderId, razorpayPaymentId, razorpaySignature }`<br>Res: `{ success: true, invoiceStatus, amountPaid, balanceDue }` | Verifies signature in DB transaction; updates invoice balance; posts GL journal entry. |
| `POST /payments/webhook` | `POST /payments/webhook` | *Public Webhook (HMAC Secret)* | Headers: `X-Razorpay-Signature`<br>Body: Raw event JSON | Deduplicates via `PaymentWebhookEvent`; reconciles payment asynchronously. |
| `POST /payments/reconcile/:invoiceId` | `POST /api/v2/finance/payments/reconcile/:invoiceId` | `finance.view` | Res: `{ reconciled: boolean, status: string, amount: number }` | Manual on-demand reconciliation with Razorpay API. |
| *New* | `POST /api/v2/finance/payments/record-offline` | `finance.create` | Req: `{ invoiceId, amount, paymentMethod: "CASH"|"BANK_TRANSFER"|"CHEQUE", reference?, notes? }`<br>Res: `Payment` record. | Records manual/offline settlements with bank reference and audit logging. |

### 4.3 Expenses & Payables APIs
| Current Method & Path | Proposed Standard Method & Path | RBAC Permission | Request / Response Contract Summary | Purpose & Improvements |
| :--- | :--- | :--- | :--- | :--- |
| `POST /finance/expenses/create` | `POST /api/v2/finance/expenses` | `expenses.create` | Req: `{ category, amount, description?, expenseDate, vendorId?, projectId?, receiptUrl? }`<br>Res: `FinanceExpense` | Creates operational expense; links optional vendor, project, and receipt. |
| `GET /finance/expenses/get-expenses` | `GET /api/v2/finance/expenses` | `expenses.view` | Query: `?status=&category=&startDate=&endDate=&page=1&limit=20`<br>Res: `{ data: FinanceExpense[], meta: { total, totalAmount } }` | Adds pagination, multi-criteria filtering, and role-based scoping (own vs org). |
| `PATCH /finance/expenses/approve/:id` | `PATCH /api/v2/finance/expenses/:id/approve` | `expenses.approve` | Res: `{ success: true, status: "APPROVED", approvedBy, approvedAt }` | Enforces managerial approval permission; records audit activity. |
| `PATCH /finance/expenses/reimburse/:id` | `PATCH /api/v2/finance/expenses/:id/reimburse` | `expenses.approve` | Req: `{ paymentMethod?, reference? }`<br>Res: `{ success: true, status: "REIMBURSED", reimbursedAt }` | Marks expense paid; creates credit/debit cash ledger entry. |
| *New* | `POST /api/v2/finance/vendors` | `finance.create` | Req: `{ name, email?, phone?, taxIdentifier?, paymentTerms? }`<br>Res: `Vendor` | Creates vendor profile for Accounts Payable tracking. |
| *New* | `POST /api/v2/finance/bills` | `finance.create` | Req: `{ vendorId, billNumber, billDate, dueDate, items: [{ description, quantity, unitPrice, taxRate }], receiptUrl? }`<br>Res: `VendorBill` | Records vendor invoice/bill payable. |
| *New* | `POST /api/v2/finance/bills/:id/pay` | `finance.create` | Req: `{ amount, paymentMethod, reference? }`<br>Res: `BillPayment` | Disburses payment against vendor bill; updates balance due. |
| *New* | `GET /api/v2/finance/payables/aging` | `finance.view` | Res: `{ current: number, days30: number, days60: number, days90: number, days90Plus: number, bills: [] }` | Accounts Payable Aging analysis. |

### 4.4 Financial Reports & Exports APIs
| Current Method & Path | Proposed Standard Method & Path | RBAC Permission | Request / Response Contract Summary | Purpose & Improvements |
| :--- | :--- | :--- | :--- | :--- |
| `GET /finance/reports/pnl` | `GET /api/v2/finance/reports/pnl` | `reports.view` | Query: `?startDate=&endDate=&basis=ACCRUAL|CASH`<br>Res: `{ revenue: { operating, other, total }, cogs, grossProfit, expenses: { byCategory: {}, total }, netIncome }` | Secure, tenant-isolated Profit & Loss report using SQL aggregates. |
| *New* | `GET /api/v2/finance/reports/balance-sheet` | `reports.view` | Query: `?asOfDate=`<br>Res: `{ assets: { current, fixed, total }, liabilities: { current, longTerm, total }, equity: { retainedEarnings, total }, balanced: boolean }` | Standard Balance Sheet generated from General Ledger. |
| *New* | `GET /api/v2/finance/reports/cash-flow` | `reports.view` | Query: `?startDate=&endDate=`<br>Res: `{ operatingActivities: number, investingActivities: number, financingActivities: number, netChangeInCash: number, endingCash: number }` | Direct/Indirect statement of Cash Flows. |
| `GET /finance/reports/revenue` | `GET /api/v2/finance/reports/revenue-breakdown` | `reports.view` | Query: `?period=MONTHLY|QUARTERLY`<br>Res: `{ periods: [{ period, invoicedAmount, collectedAmount }] }` | Breakdown of billed revenue vs collected cash over time. |
| `POST /reports/generate` | `POST /api/v2/finance/reports/export` | `reports.export` | Req: `{ reportType: "PNL"|"INVOICES"|"EXPENSES"|"AR_AGING"|"AP_AGING", format: "CSV"|"EXCEL"|"PDF", startDate?, endDate? }`<br>Res: File attachment stream | Authenticated, tenant-isolated report export. |

### 4.5 Finance AI Subsystem APIs
| Proposed Method & Path | RBAC Permission | Request / Response Contract Summary | Purpose |
| :--- | :--- | :--- | :--- |
| `POST /api/v2/finance/ai/extract-receipt` | `expenses.create` | Req: `multipart/form-data` with receipt file (`image/jpeg`, `image/png`, `application/pdf`)<br>Res: `{ vendorName, date, amount, currency, taxAmount, suggestedCategory, confidence }` | OCR & Groq LLM parsing of receipts to prepopulate expense and bill creation. |
| `POST /api/v2/finance/ai/cashflow-forecast` | `finance.view` | Req: `{ horizonDays: 30|60|90 }`<br>Res: `{ forecast: [{ date, projectedInflows, projectedOutflows, estimatedBalance }], confidenceBand, riskAlerts: [] }` | LLM + deterministic AR/AP regression forecasting upcoming cash flow pinches. |
| `POST /api/v2/finance/ai/anomaly-audit` | `audit.view` | Res: `{ anomalies: [{ entityType, id, anomalyType, description, severity, confidence }] }` | Identifies duplicate bill submissions, unusual expense spikes, or mismatched payments. |

### 4.6 Dashboard Finance Widget & KPI APIs
| Proposed Method & Path | RBAC Permission | Request / Response Contract Summary | Purpose |
| :--- | :--- | :--- | :--- |
| `GET /api/v2/finance/dashboard/summary` | `dashboard.view` | Res: `{ mrr: number, arr: number, cashOnHand: number, accountsReceivable: number, accountsPayable: number, netBurnRate: number, runwayMonths: number }` | Real-time KPI widget values for the main platform dashboard. |
| `GET /api/v2/finance/dashboard/cash-flow-widget` | `dashboard.view` | Query: `?range=30d|90d|1y`<br>Res: `{ points: [{ date, inflows, outflows, netCash }] }` | Backs the existing `cash-flow` dashboard widget. |

---

## 5. Prioritized Backend Task List

```mermaid
gantt
    title Zyoris Finance Backend Roadmap
    dateFormat  YYYY-MM-DD
    section Phase 1: Security & Schema
    Security Hotfixes (Auth & Scoping)  :crit, p1_1, 2026-11-24, 2d
    Prisma Schema Migrations (GL, AP)   :crit, p1_2, after p1_1, 3d
    section Phase 2: Invoicing & Payments
    REST Invoicing Engine & PDF         :p2_1, after p1_2, 3d
    Payment Integration & Multi-Payment :p2_2, after p2_1, 3d
    section Phase 3: Expenses & AP
    Expense Approval & S3 Receipts      :p3_1, after p2_2, 2d
    Vendor & Accounts Payable Module    :p3_2, after p3_1, 3d
    section Phase 4: Ledger & Reports
    Double-Entry Ledger Engine          :p4_1, after p3_2, 4d
    Financial Reports (P&L, Balance Sheet):p4_2, after p4_1, 3d
    section Phase 5: AI & Dashboard
    Finance AI OCR & Cashflow Engine    :p5_1, after p4_2, 3d
    Dashboard Widgets & Webhooks        :p5_2, after p5_1, 2d
    section Phase 6: Verification
    End-to-End Suite & Documentation    :p6_1, after p5_2, 3d
```

### Phase 1: Security Patching & Schema Infrastructure
- [ ] **Task 1.1: Multi-Tenant & Authentication Security Lockdown**
  - Add `requireAuth` and `requireOrganization` middleware to `/finance/reports` and `/reports` routes in `src/app.ts`.
  - Fix `getAllPayslips()` in `src/services/hr/payslipService.ts` to strictly filter by `employee: { organizationId: req.user.organizationId }`.
  - Fix `reportingService.ts` to strictly scope queries by `organizationId`.
- [ ] **Task 1.2: Prisma Schema Migrations**
  - Create migration for `Account`, `JournalEntry`, `JournalEntryItem`.
  - Create migration for `Vendor`, `VendorBill`, `VendorBillItem`, `BillPayment`.
  - Add decimal precision fields, currency, sequential numbering, and project relations to `Invoice` and `FinanceExpense`.
  - Update `ActivityEntityType` enum with `INVOICE`, `PAYMENT`, `EXPENSE`, `VENDOR`, `BILL`.
- [ ] **Task 1.3: Decimal & Currency Calculation Utility**
  - Create precision-safe calculation helpers using decimal arithmetic (avoiding JS floating-point inaccuracies).

### Phase 2: Core Invoicing & Payments Engine
- [ ] **Task 2.1: RESTful Invoicing Service (`/api/v2/finance/invoices`)**
  - Implement full CRUD with server-side pagination, status filtering, and sorting.
  - Implement sequential invoice number generator (`INV-YYYY-XXXXX`).
  - Upgrade PDFKit invoice generator with organization legal entity details, GST/tax breakdown, and customizable notes.
- [ ] **Task 2.2: Accounts Receivable & Multi-Payment Processing**
  - Upgrade Razorpay order creation to support partial payments and custom amounts.
  - Implement `record-offline` endpoint for cash, cheques, and NEFT/RTGS wire transfers.
  - Implement AR Aging service (`0-30`, `31-60`, `61-90`, `90+` days overdue).
  - Implement invoice email dispatcher using `resend` integration.

### Phase 3: Expenses, Payables & Payroll Bridge
- [ ] **Task 3.1: Expense Management & S3 Receipt Storage**
  - Integrate S3 upload pipeline (`@aws-sdk/client-s3`) for expense receipts.
  - Implement RBAC-enforced multi-stage approval workflow (`PENDING -> APPROVED -> REIMBURSED`).
  - Link approved expenses to Client / Project for billable expenses.
- [ ] **Task 3.2: Accounts Payable & Vendor Bills**
  - Implement Vendor management endpoints (`/api/v2/finance/vendors`).
  - Implement Vendor Bill creation, approval, and settlement workflows (`/api/v2/finance/bills`).
  - Implement AP Aging calculations.
- [ ] **Task 3.3: HR Payroll to Finance Ledger Bridge**
  - Refactor `payslipService.ts` to upload generated PDF payslips to S3 instead of local disk.
  - Automatically create a payroll journal entry and operational expense when a payslip batch is disbursed.

### Phase 4: General Ledger, Financial Reports & Exports
- [ ] **Task 4.1: General Ledger Transaction Engine**
  - Implement `GeneralLedgerService` with ACID database transactions.
  - Standard default Chart of Accounts seeder for new organizations (Cash, AR, AP, Revenue, Payroll Expense, Office Expense, Tax Payable).
  - Automated journal entry posting for: Invoice Paid, Bill Paid, Expense Reimbursed, Payroll Executed.
- [ ] **Task 4.2: Financial Reporting Suite**
  - Implement Profit & Loss (P&L) service with SQL `_sum` aggregation and cash vs accrual basis.
  - Implement Balance Sheet generator.
  - Implement Statement of Cash Flows (Operating, Investing, Financing).
- [ ] **Task 4.3: Secure Report Export Pipeline**
  - Implement CSV and Excel (`xlsx`) export streaming for invoices, expenses, AR/AP aging, and GL transactions.
  - Ensure all exports enforce `requirePermission(PERMISSIONS.REPORTS_EXPORT)` and tenant isolation.

### Phase 5: Finance AI Services, Dashboard & Real-Time Sync
- [ ] **Task 5.1: Receipt & Invoice OCR Parser**
  - Implement `receiptParserService.ts` combining `tesseract.js` OCR and `groq-sdk` structured JSON extraction.
  - Secure tenant-isolated temporary processing with immediate disk/memory cleanup.
- [ ] **Task 5.2: Cash Flow Forecasting & Anomaly Detection**
  - Implement predictive cash flow regression engine for 30/60/90 day horizons.
  - Implement anomaly audit tool flagging duplicate invoices, unusual expense amounts, or delayed reconciliations.
- [ ] **Task 5.3: Dashboard Widgets & Webhook Dispatch**
  - Implement `/api/v2/finance/dashboard/summary` and `/api/v2/finance/dashboard/cash-flow-widget`.
  - Connect all finance mutations to `FinanceWebhookHandler` for instant Socket.IO real-time client updates.

### Phase 6: Testing, Documentation & Frontend Coordination
- [ ] **Task 6.1: Comprehensive Backend Test Suite**
  - Unit tests for financial calculations, taxes, discounts, and GL balance validations.
  - Integration tests for all REST endpoints with Supertest.
  - Multi-tenant data leak penetration tests.
  - Concurrency & idempotency stress tests for payment verification.
- [ ] **Task 6.2: OpenAPI / Swagger Specification**
  - Publish OpenAPI 3.0 specs for all `/api/v2/finance` routes with Zod-to-OpenAPI schema synchronization.
  - Provide complete mock request/response contracts to the frontend engineer.

---

## 6. Dependencies

### 6.1 Internal Module Dependencies
1. **CRM Module (`Client`, `Customer`, `Deal`)**:
   - Invoices require customer billing details and deal references for revenue attribution.
2. **HR Module (`Employee`, `Payslip`)**:
   - Payroll runs generate salary expenses and debit cash accounts in the General Ledger.
3. **Projects Module (`Project`)**:
   - Billable expenses and milestone-based project invoices require direct `projectId` foreign key links.
4. **File Storage Subsystem (`FileUpload`, AWS S3)**:
   - Invoice PDFs, payslip PDFs, and expense receipt images require S3 signed URL generation and upload handling.
5. **Notification & Activity Bus (`activityLogger`, `domainEventBridge`)**:
   - Financial state changes emit real-time notifications to users and immutable activity timeline entries.

### 6.2 External Services & Infrastructure
1. **Razorpay API**: Gateway order generation, verification, and automated reconciliation.
2. **AWS S3**: Cloud storage for financial documents and receipts.
3. **Groq API & Tesseract.js**: Multimodal text extraction and LLM categorization for receipts and bills.
4. **Redis & BullMQ**: Asynchronous payment recovery jobs and bulk report generation queues.
5. **PostgreSQL**: Transactional database backing Prisma with row-level integrity.

---

## 7. Acceptance Criteria

### 7.1 Security & Multi-Tenancy
- [ ] Every finance endpoint rejects unauthenticated requests with `401 Unauthorized`.
- [ ] Every finance endpoint enforces `req.user.organizationId` scoping; attempting to access another organization's invoice, expense, bill, or report returns `404 Not Found` or `403 Forbidden`.
- [ ] Unauthenticated access to `/finance/reports` and `/reports` is completely blocked.
- [ ] Granular RBAC (`requirePermission`) is enforced for invoice creation, expense approval, and report generation.

### 7.2 Financial Integrity & Ledger Balance
- [ ] Every posted Journal Entry satisfies the fundamental double-entry equation: `Sum(Debits) == Sum(Credits)`. Any imbalanced transaction is rejected by the database.
- [ ] Currency values are stored using decimal precision (`Decimal(14, 2)`), eliminating floating-point rounding errors.
- [ ] Payments are strictly idempotent; resending the same `idempotencyKey` returns the existing payment record without creating duplicate gateway charges.
- [ ] Partial payments update `amountPaid` and `balanceDue` accurately; an invoice transitions to `PAID` if and only if `balanceDue <= 0`.
- [ ] Reconciled Razorpay webhooks verify cryptographic signatures using constant-time comparison to prevent timing attacks.

### 7.3 Performance & Reliability
- [ ] Invoices, expenses, and transaction lists implement database-level pagination (`limit`, `cursor`/`offset`) with response times `< 150ms` for 50,000 records.
- [ ] Heavy financial reports (P&L, Balance Sheet, Cash Flow) utilize database aggregation queries (`prisma.$queryRaw` or `aggregate`), completing in `< 500ms`.
- [ ] Generated PDF and CSV downloads stream directly to the client without loading full file buffers into container memory.

---

## 8. Backend Test Plan

### 8.1 Test Matrix

```mermaid
graph LR
    subgraph "Test Pyramid"
        UT[Unit Tests: Financial Math & Ledger Engine]
        IT[Integration Tests: REST APIs & DB Transactions]
        MT[Multi-Tenant Security & RBAC Matrix Tests]
        CT[Concurrency & Idempotency Stress Tests]
    end
    UT --> IT
    IT --> MT
    MT --> CT
```

### 8.2 Detailed Test Suites

#### Suite 1: Financial Mathematics & Ledger Unit Tests (`tests/finance/ledger.test.ts`)
- **T1.1**: Test double-entry balance validation: Verify that attempting to create a journal entry where `Debits != Credits` throws an invariant violation error.
- **T1.2**: Test invoice total calculation with multi-tier tax and discounts: Verify that rounding to 2 decimal places matches standard banking rules (Round Half Up).
- **T1.3**: Test AR/AP Aging bucketing: Provide mock bills/invoices across 15, 45, 75, and 120 days overdue; verify correct bucketing in `0-30`, `31-60`, `61-90`, and `90+` categories.

#### Suite 2: API Integration & Database Transaction Tests (`tests/finance/invoices.test.ts`, `tests/finance/expenses.test.ts`)
- **T2.1**: `POST /api/v2/finance/invoices` — Create invoice with 3 items; verify database persistence of invoice and line items in a single transaction.
- **T2.2**: `POST /api/v2/finance/payments/verify` — Simulate valid Razorpay signature; verify invoice updates to `PAID`, `balanceDue` reaches 0, and corresponding General Ledger entry is posted.
- **T2.3**: `PATCH /api/v2/finance/expenses/:id/approve` — Verify that non-managerial users receive `403 Forbidden`, while users with `expenses.approve` successfully approve the expense.

#### Suite 3: Multi-Tenant Data Isolation & Security Penetration Tests (`tests/finance/multiTenantSecurity.test.ts`)
- **T3.1**: Tenant Cross-Access Prevention: Create Invoice $A$ under Organization $1$. Authenticate as User $B$ under Organization $2$. Ensure `GET /api/v2/finance/invoices/{InvoiceA_ID}` returns `404 Not Found`.
- **T3.2**: Report Leakage Prevention: Seed expenses in Org 1 and Org 2. Request P&L report as Org 1. Verify revenue and expense numbers match only Org 1's records.
- **T3.3**: Payslip Scoping: Authenticate as an employee in Org 1; ensure `GET /hr/payslips` returns zero records belonging to Org 2.

#### Suite 4: Concurrency, Idempotency & Webhook Stress Tests (`tests/finance/paymentConcurrency.test.ts`)
- **T4.1**: Concurrent Order Creation: Send 10 simultaneous `create-order` requests with identical `idempotencyKey`; verify only 1 Razorpay order and 1 database payment record are created.
- **T4.2**: Duplicate Webhook Replay: Send duplicate `payment.captured` Razorpay webhook payloads; verify system processes the first event, marks the webhook event processed, and ignores subsequent duplicates without double-crediting the invoice.

---

## 9. Next Steps & Approval Gate

Stage 1 is complete. **No application code, routes, or database schemas have been altered or implemented.**

Upon your review and approval of this audit report and task plan, we can proceed to **Stage 2: Core Implementation**, beginning with:
1. Multi-tenant security hotfixes on unauthenticated reporting routes.
2. Prisma schema migration for Chart of Accounts, General Ledger, Vendors, and Accounts Payable.
3. Clean, standardized RESTful `/api/v2/finance` API contracts coordinated for frontend integration.
