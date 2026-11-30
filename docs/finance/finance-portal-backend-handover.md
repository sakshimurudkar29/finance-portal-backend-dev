# FINANCE PORTAL: FINAL BACKEND HANDOVER PACKAGE

**Document Version**: 1.0.0  
**Date**: November 30, 2026  
**Audience**: Engineering Leadership, Backend/Frontend Developers, DevOps, QA Engineers  
**System**: Antigravity ERP – Finance, Billing, Payments & Expense Management Subsystem  
**Scope**: Complete Stage 1–7 Handover Package  

---

## 1. Final Backend Architecture Overview

The Finance Portal backend is designed as a high-integrity, multi-tenant transactional financial engine built with **Node.js, Express, TypeScript, Prisma ORM, and PostgreSQL**. It coordinates customer billing, online payment gateways, offline settlement tracking, employee reimbursement claims, operational bank-feed expenses, and executive financial reporting.

### 1.1 Architectural Topology

```mermaid
flowchart TD
    Client["Client Layer (Web / Mobile / Webhooks)"] --> API["API Gateway & Reverse Proxy (Nginx)"]
    API --> AuthMW["Auth & Multi-Tenant MW (JWT + Org Scope)"]
    AuthMW --> RBAC["RBAC Middleware (requirePermission)"]
    
    subgraph CoreRouters ["Finance Routing Layer"]
        InvR["Invoice Router (/finance/invoices)"]
        PayR["Payment Router (/payments)"]
        ExpR["Expense Router (/finance/expenses)"]
        RepR["Reporting Router (/finance/reports)"]
        DashR["Dashboard Router (/dashboard)"]
        PaySlipR["Payslip Router (/hr/payslips)"]
    end
    
    RBAC --> CoreRouters
    
    subgraph Coordinators ["Transactional Coordinators"]
        PayCoord["Payment Coordinator Service"]
        ExpCoord["Expense Coordinator Service"]
        InvService["Invoice Lifecycle Service"]
        RepService["Financial Metrics & Reporting Engine"]
    end
    
    InvR --> InvService
    PayR --> PayCoord
    ExpR --> ExpCoord
    RepR --> RepService
    DashR --> RepService
    
    subgraph IntegrityLayer ["Financial Integrity & Data Layer"]
        MoneyLib["Decimal Precision (money.ts)"]
        Scrubber["Sensitive Metadata Scrubber"]
        AuditTrail["Immutable Audit History"]
        DB[(PostgreSQL / Prisma ORM)]
    end
    
    Coordinators --> MoneyLib
    Coordinators --> Scrubber
    Coordinators --> AuditTrail
    Coordinators --> DB
    
    subgraph Adapters ["External & Notification Adapters"]
        RzpSDK["Razorpay Payment Gateway"]
        NotifAdapter["Finance Notification Adapter"]
        PDFGen["PDFKit Document Generator"]
    end
    
    PayCoord --> RzpSDK
    InvService --> NotifAdapter
    PayCoord --> NotifAdapter
    InvR --> PDFGen
    PaySlipR --> PDFGen
```

### 1.2 Core Subsystem Responsibilities
1. **Invoice Subsystem**: Manages invoice lifecycles (`DRAFT` $\rightarrow$ `SENT` $\rightarrow$ `PARTIALLY_PAID` $\rightarrow$ `PAID` / `OVERDUE`), line-item tax and discounts, persisted balances (`totalAmount`, `paidAmount`, `balanceDue`), and server-side PDF generation.
2. **Payment & Settlement Coordinator**: Coordinates online gateway transactions (Razorpay) and offline settlements (Cash, Bank Transfer, Cheque). Enforces strict overpayment prevention, idempotent payment replays, and non-destructive partial/full refund balancing.
3. **Expense & Claim Coordinator**: Reconciles dual-stream expenses: external bank/CSV feeds (`Expense`) and internal employee reimbursement claims (`FinanceExpense`) with approval workflows (`PENDING`, `APPROVED`, `REIMBURSED`), exclusion of rejected/reversed claims, and duplicate detection.
4. **Financial Reporting Engine**: Generates P&L statements, revenue breakdowns, operating expense reports, and cash vs. accrual comparison metrics. Deducts refunds from gross receipts to compute true net cash collections.
5. **Executive Dashboard & KPI Hub**: Exposes consolidated KPI statistics (`leadsCount`, `totalDealValue`, `revenue`, `overdueTasks`, `emailsSent`, `callsToday`) with timezone normalization, CFO summaries, and payment reconciliation discrepancy counters.
6. **HR Payslips Subsystem**: Delivers employee self-service payslip retrieval with strict intra-organizational privacy isolation alongside administrative generation and PDF export.

---

## 2. Complete API Endpoint Inventory

All endpoints operate under the standard base URL and require HTTP Bearer authentication unless explicitly designated as unauthenticated.

### 2.1 Invoices Subsystem (`/finance/invoices`)

| Method | Endpoint | Required Permission | Request Parameters / Body | Response Contract | Common Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/finance/invoices/create` | `invoices:create` | Body: `clientName`, `dueDate`, `status`, `items[]`, optional `taxRate`, `discountType`, `discountValue`, `settlement` | Returns created `Invoice` with persisted `totalAmount`, `paidAmount`, `balanceDue` | `400` (Validation / Direct PAID without evidence), `403` |
| `PATCH`| `/finance/invoices/update-invoice/:id` | `invoices:update` | Path: `id`<br>Body: optional `clientName`, `dueDate`, `status` | Returns updated `Invoice` entity; emits `INVOICE_UPDATED` audit | `400` (Invalid status transition), `404`, `403` |
| `POST` | `/finance/invoices/:id/record-payment` | `invoices:update` | Path: `id`<br>Header: optional `Idempotency-Key`<br>Body: `amount`, optional `method`, `reference`, `idempotencyKey`, `paidAt`, `notes` | Returns `{ success, data: { payment, invoice, amountPaid, balanceDue, invoiceStatus, alreadySettled } }` | `400` (Overpayment / Invalid amount), `404`, `409` (Key conflict) |
| `GET`  | `/finance/invoices/get-invoices` | `invoices:view` | Query: optional `status`, `reconciliationStatus` | Returns array of `Invoice` entities with `items` | `401`, `403` |
| `GET`  | `/finance/invoices/get-invoice/:id` | `invoices:view` | Path: `id` | Returns single `Invoice` entity with `items` | `404` (Not found or other tenant), `403` |
| `GET`  | `/finance/invoices/:id/pdf` | `invoices:view` | Path: `id` | Stream: `application/pdf` binary attachment | `404`, `403` |
| `GET`  | `/finance/invoices/history/:id` | `invoices:view` | Path: `id` | Returns chronological `InvoiceAudit[]` records (redacted metadata) | `404`, `403` |
| `GET`  | `/finance/invoices/:id/history` | `invoices:view` | Path: `id` | REST alias for `/history/:id` | `404`, `403` |

### 2.2 Payments Subsystem (`/payments`)

| Method | Endpoint | Required Permission / Role | Request Parameters / Body | Response Contract | Common Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/payments/create-order` | `payments:create` (or `invoices:update`) | Header: optional `Idempotency-Key`<br>Body: `invoiceId`, `amount`, optional `idempotencyKey` | Returns `{ success, data: { orderId, amount, currency, paymentId, keyId } }` | `400` (Overpayment / Paid invoice), `404`, `409` (Conflict) |
| `POST` | `/payments/verify` | `payments:create` (or `invoices:update`) | Body: `invoiceId`, `orderId`, `paymentId`, `signature` | Returns `{ success, message, invoiceStatus, data: Payment }` | `400` (Invalid signature), `404`, `409` (Verified with different ID) |
| `POST` | `/payments/refund` | `payments:manage` (or `invoices:update`) | Body: `paymentId`, optional `amount`, `reason`, `refundId` | Returns `{ success, data: { payment, invoice, refundedAmount, cumulativeRefundedAmount, balanceDue } }` | `400` (Refund > refundable amount), `404` |
| `GET`  | `/payments/dashboard` | `payments:view` (or `invoices:view`) | None | Returns `{ todayRevenue, weekRevenue, monthRevenue, reconciliationDiscrepanciesCount, ... }` | `401`, `403` |
| `POST` | `/payments/reconcile/:invoiceId` | `payments:manage` (or `invoices:update`) | Path: `invoiceId`<br>Body: optional `{ confirmGhostReset: boolean }` | Returns gateway reconciliation report with discrepancies | `404`, `403`, `500` |
| `POST` | `/payments/retry/:invoiceId` | `payments:manage` (or `invoices:update`) | Path: `invoiceId` | Resumes active order or creates new order for outstanding balance | `400` (Already paid), `404` |
| `GET`  | `/payments/status/:orderId` | `payments:view` (or `invoices:view`) | Path: `orderId` | Returns payment record and gateway status | `404`, `403` |
| `GET`  | `/payments/:paymentId/history`| `payments:view` (or `invoices:view`) | Path: `paymentId` | Returns immutable `PaymentEvent[]` chronological audit trail | `404`, `403` |
| `GET`  | `/payments/analytics` | `payments:view` (or `invoices:view`) | None | Returns success rates, retry counts, recovery rates, and method breakdown | `401`, `403` |
| `GET`  | `/payments/export` | `payments:view` (or `invoices:view`) | None | Stream: `text/csv` attachment of payments | `401`, `403` |
| `GET`  | `/payments/` | `payments:view` (or `invoices:view`) | Query: optional `invoiceId`, `status`, `method`, `from`, `to`, `minAmount`, `maxAmount` | Returns list of payment entities | `401`, `403` |
| `POST` | `/payments/webhook` | **Unauthenticated** (HMAC-SHA256 signature verified) | Headers: `X-Razorpay-Signature`, optional `X-Razorpay-Event-Id`<br>Body: Raw JSON webhook payload | Returns `{ success: true, message: string }` | `400` (Malformed body), `401` (Bad signature), `503` (No secret configured) |
| `GET`  | `/payments/health` | `ADMIN`, `CEO` | None | Returns database, gateway, webhook secret, and scheduler health | `401`, `403`, `503` |

### 2.3 Expenses Subsystem (`/finance/expenses`)

| Method | Endpoint | Required Permission | Request Parameters / Body | Response Contract | Common Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `POST` | `/finance/expenses/create` | `expenses:create` | Body: `category`, `amount`, `expenseDate`, optional `description` | Returns created `FinanceExpense` with status `PENDING` | `400` (Duplicate submission within 60s), `403` |
| `GET`  | `/finance/expenses/get-expenses` | `expenses:view` | None | Returns array of `FinanceExpense` entities for organization | `401`, `403` |
| `GET`  | `/finance/expenses/get-expense/:id`| `expenses:view` | Path: `id` | Returns `FinanceExpense` with rejection/reversal reasons | `404`, `403` |
| `PATCH`| `/finance/expenses/update-expense/:id`| `expenses:create` | Path: `id`<br>Body: optional `category`, `amount`, `expenseDate`, `description` | Returns updated `FinanceExpense` | `400` (Invalid transition), `404` |
| `PATCH`| `/finance/expenses/approve/:id` | `expenses:approve` | Path: `id` | Transitions status to `APPROVED`; logs audit | `400` (Invalid state), `404` |
| `PATCH`| `/finance/expenses/reject/:id` | `expenses:approve` | Path: `id`<br>Body: `{ reason: string }` | Excludes claim from P&L; logs `EXPENSE_REJECTED` | `400` (Missing reason), `404` |
| `PATCH`| `/finance/expenses/reimburse/:id` | `expenses:approve` | Path: `id`<br>Body: optional `method`, `reference`, `notes` | Transitions status to `REIMBURSED`; logs audit | `400` (Not approved first), `404` |
| `POST` | `/finance/expenses/reverse/:id` | `expenses:approve` | Path: `id`<br>Body: `{ reason: string }` | Excludes claim from P&L; logs `EXPENSE_REVERSED` | `400` (Missing reason), `404` |
| `DELETE`| `/finance/expenses/delete-expense/:id`| `expenses:create` | Path: `id` | Returns `400 DELETION_DISABLED` (Soft-disabled to preserve audit trail) | `400 DELETION_DISABLED` |
| `GET`  | `/finance/expenses/dashboard` | `expenses:view` | None | Returns unified totals: `totalRevenue`, `totalExpenses`, `internalExpensesTotal`, `externalExpensesTotal`, etc. | `401`, `403` |
| `GET`  | `/finance/expenses/analytics` | `expenses:view` | None | Returns category aggregation of approved/reimbursed claims | `401`, `403` |
| `GET`  | `/finance/expenses/monthly-trend` | `expenses:view` | None | Returns month-by-month expense totals | `401`, `403` |
| `GET`  | `/finance/expenses/export` | `reports:export` | None | Stream: `text/csv` export of organization expenses | `401`, `403` |
| `GET`  | `/finance/expenses/history/:id` | `expenses:view` | Path: `id` | Returns chronological `AuditLog[]` for expense claim | `401`, `403` |

### 2.4 Reporting Subsystem (`/finance/reports` & `/reports`)

| Method | Endpoint | Required Permission | Request Parameters / Body | Response Contract | Common Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET`  | `/finance/reports/pnl` | `reports:view` | None | Returns Profit and Loss summary: revenue, unified expenses, net margin | `401`, `403`, `500` |
| `GET`  | `/finance/reports/revenue` | `reports:view` | None | Returns accrual revenue breakdown by customer and timeline | `401`, `403`, `500` |
| `GET`  | `/finance/reports/expenses` | `reports:view` | None | Returns operational expense report (external feeds + valid claims) | `401`, `403`, `500` |
| `GET`  | `/finance/reports/cash-vs-accrual` | `reports:view` | None | Returns comparative report: accrual revenue vs. net cash collections | `401`, `403`, `500` |
| `POST` | `/reports/generate` | `reports:export` | Body: `{ entity: "invoices" | "expenses" | "leads" | "deals" | "attendance", format: "csv" | "pdf" }` | Stream: CSV or PDF attachment filtered strictly to user's organization | `400` (Invalid entity/format), `403`, `500` |

### 2.5 Dashboards & KPI Subsystem (`/dashboard`)

| Method | Endpoint | Required Permission | Request Parameters / Body | Response Contract | Common Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET`  | `/api/dashboard/kpi-stats` | `dashboard.view` | Query/Header: optional `timezone`, `timezoneOffset` | Returns `{ leadsCount, totalDealValue, revenue, overdueTasks, emailsSent, callsToday }` | `401`, `403` |
| `GET`  | `/dashboard` (and `/overview`, `/hub`) | `dashboard.view` | None | Returns central executive hub payload (tasks, pipeline, risks, attention items) | `401`, `403` |
| `GET`  | `/dashboard/cfo` | `dashboard.view` | None | Returns margin trends, unified expense summaries, and pending approval breakdown | `401`, `403` |
| `GET`  | `/dashboard/stats` | `requireAuth`, `requireOrganization` | None | Returns high-level summary cards (leads, deal value, revenue, overdue tasks) | `400`, `401` |

### 2.6 HR Payslips Subsystem (`/hr/payslips`)

| Method | Endpoint | Required Permission / Scope | Request Parameters / Body | Response Contract | Common Error Codes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `GET`  | `/hr/payslips/my-payslips` | Authenticated Employee | None | Returns array of personal payslips for the authenticated employee | `401`, `404` (No employee profile) |
| `GET`  | `/hr/payslips/my-payslips/:id/download` | Authenticated Employee | Path: `id` | Stream: Personal payslip PDF attachment (cross-employee access blocked) | `404` (Not found / unauthorized) |
| `POST` | `/hr/payslips/generate` | `payslips:create` | Body: `{ employeeId, month, year }` | Generates employee payslip entity and PDF | `400`, `403` |
| `GET`  | `/hr/payslips` | `payslips:view` | None | Returns list of all employee payslips in organization (Admin view) | `401`, `403` |
| `GET`  | `/hr/payslips/:id/download` | `payslips:view` | Path: `id` | Stream: Administrative PDF download for any org employee | `404`, `403` |

---

## 3. Authentication & RBAC Documentation

### 3.1 Token Structure & Claims
The application uses JSON Web Tokens (JWT) signed using HMAC-SHA256 with the secret defined in `JWT_SECRET`.
```json
{
  "userId": "usr_987654321",
  "organizationId": "org_123456789",
  "role": "FINANCE_MANAGER",
  "iat": 1796040000,
  "exp": 1796126400
}
```

### 3.2 Middleware Execution Chain
```mermaid
flowchart LR
    Request["Incoming HTTP Request"] --> Auth["requireAuth (Verify JWT & User Active)"]
    Auth --> Org["requireOrganization (Verify orgId Present)"]
    Org --> Perm["requirePermission (Check Cache / DB)"]
    Perm --> Handler["Route Controller"]
```

1. **`requireAuth`**: Validates the Bearer token in the `Authorization` header, verifies the user exists in PostgreSQL, and confirms the account is not suspended (`isActive === true`, `isSuspended === false`).
2. **`requireOrganization`**: Guarantees `req.user.organizationId` is populated. Requests without valid organizational tenancy return `403 Forbidden`.
3. **`requirePermission(permissionKey)`**: Checks cached user permissions for the current organization. If missing, queries database role assignments.
4. **Admin/CEO Fallback**: Users with roles `ADMIN` or `CEO` automatically bypass granular permission checks on payment management endpoints to preserve administrative operational authority.

### 3.3 Fine-Grained Permissions Directory

| Permission Key | Description | Typical Assigned Roles |
| :--- | :--- | :--- |
| `invoices:create` | Create new invoices and drafts | Finance Manager, Billing Specialist, Admin |
| `invoices:update` | Update invoices and record offline payments | Finance Manager, Collections Agent, Admin |
| `invoices:view` | View invoices, audit trails, and download PDFs | Finance, Sales Rep, Auditor, Admin |
| `payments:create` | Initialize gateway orders and verify payments | Finance Manager, Billing Specialist, Admin |
| `payments:manage` | Process refunds, retry payments, and reconcile | Finance Manager, CFO, Admin |
| `payments:view` | View payment histories, analytics, and exports | Finance, Billing, Executive, Auditor |
| `expenses:create` | Submit expense reimbursement claims | All Employees, Contractors |
| `expenses:approve` | Approve, reject, reimburse, or reverse claims | Manager, Department Head, CFO, Admin |
| `expenses:view` | View expense claims, analytics, and summaries | Finance, Manager, Executive, Auditor |
| `reports:view` | View P&L, revenue, and cash-vs-accrual reports | CFO, Finance Director, Executive |
| `reports:export` | Generate and download CSV / PDF reports | Finance, Executive, Auditor |
| `dashboard.view` | Access central dashboard hub and KPI statistics | All Authenticated Employees |
| `payslips:view` | View and download all company payslips | HR Manager, Payroll Officer, Admin |
| `payslips:create` | Generate monthly payslips | HR Manager, Payroll Officer |

### 3.4 Intra-Organizational Privacy Rules
* Standard multi-tenancy ensures Organization A cannot view Organization B data (`where: { organizationId }`).
* **Intra-Organizational Employee Privacy**: Employees in Organization A cannot view each other's salaries or payslips. Calling `GET /hr/payslips/my-payslips` or `/my-payslips/:id/download` resolves exclusively against `req.user.userId`. Attempting to access another employee's payslip ID returns `404 Not Found`.

---

## 4. Database & Financial Integrity Overview

### 4.1 Precision Arithmetic & Zero Floating-Point Drift
* All money values in the database are stored as PostgreSQL `Decimal(12, 2)` or `Decimal(15, 2)`.
* In-memory calculations use the `Decimal.js` library wrapped in [money.ts](file:///d:/Development/Project/work/src/shared/utils/money.ts).
* Native JavaScript floating-point numbers (`number`) are converted immediately via `toMoney()` and serialized back to numbers only at the API response boundary.

### 4.2 Invoice Balance Invariants
At all stages of the invoice lifecycle, the system guarantees:
$$\text{balanceDue} = \max\Big(0, \text{totalAmount} - \text{paidAmount}\Big)$$
* If $\text{paidAmount} == 0$, status is `SENT` or `OVERDUE` (if past `dueDate`).
* If $0 < \text{paidAmount} < \text{totalAmount}$, status is `PARTIALLY_PAID`.
* If $\text{paidAmount} \ge \text{totalAmount}$, status is `PAID` and $\text{balanceDue} = 0$.

### 4.3 Refund Coordination & Ledger Invariants
* **Non-Destructive Refund Policy**: When a payment is refunded (partially or fully), `Payment.amount` is **never decremented**. The gross amount remains intact for audit reconciliation.
* **Cumulative Refund Tracking**: Refunds create an immutable `PaymentEvent` record with metadata:
  ```json
  {
    "refundId": "rfnd_12345",
    "refundAmount": 2500,
    "originalPaymentAmount": 10000,
    "cumulativeRefundedAmount": 2500,
    "remainingRefundableAmount": 7500,
    "isFullRefund": false
  }
  ```
* **Invoice Restoration**: The parent invoice's `paidAmount` and `balanceDue` are recalculated within a transaction based on net collected funds across all related payments. If an invoice was `PAID`, a partial refund automatically returns it to `PARTIALLY_PAID`.

### 4.4 Dual-Stream Expense Deduplication
* External accounting feeds (`Expense`) and internal employee claims (`FinanceExpense`) are aggregated dynamically via `reconcilePnLExpenses`.
* Claims with `EXPENSE_REJECTED` or `EXPENSE_REVERSED` in their audit logs are excluded.
* Cross-stream duplicate detection flags external feed entries that match an internal claim within $\pm ₹0.01$ and $\le 3$ days of occurrence.

### 4.5 Database-Enforced Idempotency & Race Handling
* Manual payments derive an idempotency key: `${organizationId}:manual_pay:${key}`.
* External expenses derive an external ID: `${organizationId}:ext:${externalId}`.
* Concurrent duplicate requests hitting PostgreSQL unique constraints (`P2002`) are caught outside the transaction. The coordinator re-fetches the existing record, validates payload parity (amount, date, currency), and returns an idempotent replay without duplicate side-effects. Conflicting payloads return `409 Conflict`.

### 4.6 Sensitive Metadata Redaction
* Centralized in [metadataScrubber.ts](file:///d:/Development/Project/work/src/shared/utils/metadataScrubber.ts).
* Recursively inspects all audit logs (`InvoiceAudit`, `PaymentEvent`, `AuditLog`) before writing to the database.
* Sensitive keys (`password`, `token`, `secret`, `authorization`, `creditCard`, `cvv`) are replaced with `"[REDACTED]"`.
* Raw values matching Visa, MasterCard, Amex, or Discover formats are masked as `"[REDACTED_CARD]"`; JWTs are masked as `"[REDACTED_TOKEN]"`.
* Identifiers (`id`, `invoiceId`, `reference`, `status`) are whitelisted to prevent false positives on timestamp strings.

---

## 5. Environment Variable Requirements

> [!CAUTION]
> Never commit actual credentials, private keys, or API tokens to source control. Use the exact variable names below with staging or production vault secrets.

```bash
# Server & Environment Configuration
NODE_ENV=development                       # 'development', 'test', or 'production'
PORT=5000                                  # Server listening port
CLIENT_URL=http://localhost:3000           # Permitted CORS frontend origin

# PostgreSQL Database (Prisma)
# Format: postgresql://<USER>:<PASSWORD>@<HOST>:<PORT>/<DATABASE>?schema=public&sslmode=prefer
DATABASE_URL="postgresql://<DB_USER>:<DB_PASSWORD>@<DB_HOST>:5432/<DB_NAME>?schema=public"

# Authentication & Security
JWT_SECRET="<SECURE_RANDOM_HMAC_SHA256_SECRET_MIN_32_CHARS>"
JWT_EXPIRES_IN="7d"

# Razorpay Payment Gateway Integration
KEY_ID="<RAZORPAY_MERCHANT_KEY_ID>"         # Starts with 'rzp_test_' or 'rzp_live_'
KEY_SECRET="<RAZORPAY_MERCHANT_KEY_SECRET>"
RAZORPAY_WEBHOOK_SECRET="<RAZORPAY_WEBHOOK_HMAC_SECRET>"

# Operational Timing & Recovery (Optional)
PAYMENT_EXPIRY_MS=1800000                  # Order expiration threshold in ms (default: 30 minutes)
```

---

## 6. Local Setup & Execution Instructions

### 6.1 Prerequisites
* Node.js v18.17.0+ or v20.x
* npm v9.x or v10.x
* Local PostgreSQL instance (or Docker container running PostgreSQL 14+)

### 6.2 Step-by-Step Local Deployment

1. **Clone & Install Dependencies**:
   ```bash
   git clone <REPOSITORY_URL>
   cd work
   npm install
   ```

2. **Configure Environment Variables**:
   ```bash
   cp .env.example .env
   # Edit .env with your local PostgreSQL credentials and test keys
   ```

3. **Generate Prisma Client & Initialize Database**:
   ```bash
   npx prisma generate
   # Run migrations against your local database (NEVER against production!)
   npx prisma migrate dev --name init
   ```

4. **Build TypeScript Project**:
   ```bash
   npm run build
   # Or verify compilation without emitting files:
   node --max-old-space-size=4096 ./node_modules/typescript/bin/tsc --noEmit
   ```

5. **Start Application Server**:
   ```bash
   # Development mode with hot reload:
   npm run dev

   # Production mode:
   node dist/src/index.js
   ```

6. **Verify Subsystem Health**:
   Make an authenticated request to `GET /payments/health` using an admin token to confirm database connectivity, Razorpay credential status, and webhook configuration.

---

## 7. Test Execution Commands & Verified Results

### 7.1 Verification Commands
All test suites execute within isolated mock environments without requiring external database or third-party network connections.

```bash
# 1. Verify TypeScript compilation (0 errors required)
node --max-old-space-size=4096 ./node_modules/typescript/bin/tsc --noEmit

# 2. Run the complete automated regression suite
npm test

# 3. Run individual financial test suites
npx jest tests/audit/financialObservability.test.ts --runInBand
npx jest tests/audit/externalExpenseDeduplication.test.ts --runInBand
npx jest tests/audit/manualPaymentIdempotency.test.ts --runInBand
npx jest src/__tests__/paymentCoordinator.test.ts --runInBand
npx jest src/__tests__/invoiceAuditAndProtection.test.ts --runInBand
npx jest src/__tests__/expenseCoordinator.test.ts --runInBand
npx jest src/__tests__/dashboardHub.test.ts --runInBand
npx jest src/__tests__/employeePayslipPrivacy.test.ts --runInBand
```

### 7.2 Verified Test Results (Stage 7 Audit Baseline)

```
Test Suites: 15 passed, 15 total
Tests:       324 passed, 324 total
Snapshots:   0 total
Time:        41.82 s
Result:      100% PASS RATE — ZERO FAILURES
```

| Suite Path | Test Count | Domain Covered | Status |
| :--- | :---: | :--- | :--- |
| `tests/audit/financialObservability.test.ts` | 14 | Webhook capture, audit redaction, structured logging | **PASSED** |
| `tests/audit/externalExpenseDeduplication.test.ts` | 10 | Namespaced external ID, P2002 race recovery | **PASSED** |
| `tests/audit/manualPaymentIdempotency.test.ts` | 14 | Manual payment idempotency, replay, conflict guard | **PASSED** |
| `src/__tests__/paymentCoordinator.test.ts` | 23 | Payment settlement, refund balance restoration | **PASSED** |
| `src/__tests__/invoiceAuditAndProtection.test.ts` | 28 | Immutable invoice audit history, status transitions | **PASSED** |
| `src/__tests__/paymentReconciliation.test.ts` | 18 | Gateway reconciliation, ghost order recovery | **PASSED** |
| `src/__tests__/expenseCoordinator.test.ts` | 25 | Expense claims, approvals, reversals, P&L cross-checks | **PASSED** |
| `src/__tests__/financeExpenseRoute.test.ts` | 18 | Expense HTTP routes, permission guards, deletion lock | **PASSED** |
| `src/__tests__/payment.test.ts` | 21 | Razorpay orders, verify endpoint, retry handling | **PASSED** |
| `src/__tests__/invoiceService.test.ts` | 19 | Invoice totals, tax verification, discount calculations | **PASSED** |
| `src/__tests__/money.test.ts` | 21 | Decimal.js precision, addition, subtraction, comparisons | **PASSED** |
| `src/__tests__/dashboardHub.test.ts` | 59 | Central executive hub overview, pipeline, attention items | **PASSED** |
| `src/__tests__/dashboardKpiStats.test.ts` | 14 | Six Key Metrics, timezone offsets, revenue aggregation | **PASSED** |
| `src/__tests__/employeePayslipPrivacy.test.ts` | 9 | Self-service payslips, intra-org privacy isolation | **PASSED** |
| `src/__tests__/financeSecurityHotfix.test.ts` | 21 | RBAC security, token authentication, route guards | **PASSED** |

---

## 8. Frontend Integration Instructions

### 8.1 API Client Setup & Token Interception
Configure your frontend Axios / Fetch client to inject the JWT access token and handle standard error codes:

```typescript
import axios from 'axios';

export const apiClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:5000',
  timeout: 15000,
});

apiClient.interceptors.request.use((config) => {
  const token = localStorage.getItem('access_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);
```

### 8.2 Invoice Balance Display Rules
Always present financial status badges based on the persisted values:
* If `invoice.status === 'PAID'` (or `balanceDue <= 0`): Display **PAID** (Green).
* If `invoice.status === 'PARTIALLY_PAID'` (or `paidAmount > 0` and `balanceDue > 0`): Display **PARTIALLY PAID** (Amber) with subtext: `"Due: ₹" + invoice.balanceDue`.
* If `invoice.status === 'OVERDUE'`: Display **OVERDUE** (Red).
* In payment dialogs, disable the "Submit" button if `inputAmount > invoice.balanceDue` to prevent rejection by the backend overpayment guard.

### 8.3 Offline Payment Form (Cash / Bank Transfer)
When opening an offline settlement modal, generate a unique client UUID and pass it in the `Idempotency-Key` header:

```typescript
import { v4 as uuidv4 } from 'uuid';

export async function submitManualPayment(invoiceId: string, payload: { amount: number; method: string; reference?: string; notes?: string }) {
  const idempotencyKey = uuidv4();
  return apiClient.post(`/finance/invoices/${invoiceId}/record-payment`, payload, {
    headers: { 'Idempotency-Key': idempotencyKey }
  });
}
```

### 8.4 Razorpay Checkout Workflow
1. Request gateway order: `POST /payments/create-order` $\rightarrow$ returns `{ orderId, amount, keyId }`.
2. Initialize Razorpay Checkout modal with `order_id: orderId` and `key: keyId`.
3. In the Razorpay modal `handler` callback, send verification payload:
   ```typescript
   const rzpOptions = {
     key: orderData.keyId,
     amount: orderData.amount * 100, // paise
     currency: "INR",
     order_id: orderData.orderId,
     handler: async (response) => {
       const verifyRes = await apiClient.post('/payments/verify', {
         invoiceId: currentInvoiceId,
         orderId: response.razorpay_order_id,
         paymentId: response.razorpay_payment_id,
         signature: response.razorpay_signature,
       });
       if (verifyRes.data.success) {
         showSuccessModal("Payment confirmed!");
       }
     }
   };
   ```

### 8.5 Binary PDF Stream Downloads
When calling `/finance/invoices/:id/pdf` or `/hr/payslips/my-payslips/:id/download`, specify `responseType: 'blob'`:
```typescript
export async function downloadInvoicePdf(invoiceId: string) {
  const response = await apiClient.get(`/finance/invoices/${invoiceId}/pdf`, {
    responseType: 'blob'
  });
  const url = window.URL.createObjectURL(new Blob([response.data], { type: 'application/pdf' }));
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', `invoice-${invoiceId}.pdf`);
  document.body.appendChild(link);
  link.click();
  link.remove();
}
```

---

## 9. Known Limitations & Deferred Features

The following matrix documents the exact status of all 16 domains evaluated during the Stage 7 audit:

| Domain | Status | Architectural Invariant & Current Limitation |
| :--- | :--- | :--- |
| **Invoices** | `IMPLEMENTED AND VERIFIED` | Fully verified across line items, decimal math, balances, and PDFs. |
| **Payments** | `IMPLEMENTED AND VERIFIED` | Gateway order creation, verification, offline settlements, idempotency. |
| **Refunds** | `IMPLEMENTED AND VERIFIED` | Non-destructive refunds, cumulative tracking, invoice balance updates. |
| **Expenses (External)** | `IMPLEMENTED AND VERIFIED` | Ingestion, org namespacing, payload parity validation, P2002 race handling. |
| **Employee Claims** | `IMPLEMENTED AND VERIFIED` | Lifecycles, 60s duplicate lock, approval/rejection/reimbursement/reversal. |
| **Accounts Receivable** | `IMPLEMENTED AND VERIFIED` | Outstanding balance tracking, overdue date filtering, aging metrics. |
| **Accounts Payable** | `PARTIALLY IMPLEMENTED` | Operational payables exist via approved claims and external feeds; dedicated multi-vendor AP ledger is deferred. |
| **General Ledger** | **`NOT IMPLEMENTED`** | **Explicit Reality**: Antigravity ERP is a **transactional financial engine**. There are **no** `JournalEntry` or `JournalLine` models in Prisma schema. Double-entry book-keeping (debits/credits, trial balance) is **not implemented**. Reversals log `ledgerReversalDeferred: true`. |
| **Vendor Bills** | **`NOT IMPLEMENTED`** | Dedicated `VendorBill` and purchase order matching models do not exist. |
| **Payroll** | `PARTIALLY IMPLEMENTED` | Payslip self-service, admin generation, and PDF downloads are verified. Full automated gross-to-net tax calculation engines (PF/ESI/TDS filing) are deferred. |
| **GST / Tax Handling** | `IMPLEMENTED AND VERIFIED` | Per-item tax rates, discounts, subtotal/tax calculations, and verification flags. |
| **Financial Reporting** | `IMPLEMENTED AND VERIFIED` | P&L, revenue breakdown, expense breakdown, and cash vs. accrual metrics. |
| **Data Exports** | `IMPLEMENTED AND VERIFIED` | Multi-entity CSV/PDF exports scoped strictly by organization. |
| **Overdue Reminders** | `IMPLEMENTED AND VERIFIED` | Deduplicated event notifications for invoice creation, overdue, and payment. |
| **Financial Audit Logs** | `IMPLEMENTED AND VERIFIED` | Immutable audit trails with centralized sensitive metadata redaction. |
| **Dashboard & KPI APIs** | `IMPLEMENTED AND VERIFIED` | Six Key Metrics with timezone normalization, CFO dashboard, hub overview. |

---

## 10. Staging & Production Deployment Prerequisites

Before promoting the backend to staging and live production environments, complete the following verification steps:

### 10.1 Reverse-Proxy Raw Body Preservation (Critical for Webhooks)
* **Risk**: Razorpay webhooks require the exact unparsed byte buffer to verify the HMAC-SHA256 signature.
* **Prerequisite**: Ensure Nginx, AWS API Gateway, or Cloudflare does **not** decompress, alter, or parse the body of `POST /payments/webhook` before passing it to the Node.js backend.
* **Nginx Example**:
  ```nginx
  location /payments/webhook {
      proxy_pass http://backend_upstream;
      proxy_set_header X-Razorpay-Signature $http_x_razorpay_signature;
      proxy_set_header X-Razorpay-Event-Id $http_x_razorpay_event_id;
      proxy_buffering off;
  }
  ```

### 10.2 Distributed Expiry Scheduler in Multi-Instance Deployments
* **Risk**: The payment expiration worker currently runs in-process. In a horizontally autoscaling cluster (e.g. Kubernetes, AWS ECS), multiple containers could race to expire pending orders simultaneously.
* **Prerequisite**: Wrap the background expiry task in a distributed lock (e.g. BullMQ with Redis, or PostgreSQL `pg_try_advisory_xact_lock`) so only one node executes the check per interval.

### 10.3 Cloud Object Storage for Generated PDFs
* **Risk**: Generated payslip PDFs are currently saved to local storage (`/uploads/payslips/`). In stateless cloud containers, local files are wiped on container restart.
* **Prerequisite**: Implement an S3-compatible cloud storage adapter (AWS S3, Google Cloud Storage, or Cloudflare R2) with signed URLs for persistent document downloads.

### 10.4 Connection Pooling on PostgreSQL / Neon
* **Risk**: High-frequency webhook spikes or concurrent reporting queries can exhaust database connections.
* **Prerequisite**: Configure PgBouncer in transaction pooling mode on Neon / PostgreSQL and size the connection pool string appropriately:
  ```bash
  DATABASE_URL="postgresql://<USER>:<PASS>@<HOST>:5432/<DB>?pgbouncer=true&connection_limit=20"
  ```

### 10.5 Pre-Production Launch Sign-Off Checklist
- [ ] Staging webhook endpoint verified against live Razorpay Webhook Simulator.
- [ ] All production environment variables injected via encrypted secret store.
- [ ] Database backup and Point-in-Time Recovery (PITR) enabled.
- [ ] Alert configured for `reconciliationDiscrepanciesCount > 0` on payment dashboard.
- [ ] Rate limiting active on `/payments/create-order` to prevent brute-force attacks.
