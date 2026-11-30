# FINANCE PORTAL: FRONTEND INTEGRATION & API HANDOVER DOCUMENT

**Document Version**: 1.0.0  
**Target Audience**: Frontend Engineers, Mobile Developers, and Integration Specialists  
**Scope**: Invoices, Payments, Expenses, Reports, HR Payslips, and Dashboards  
**Base URL**: `https://api.zyoris.com` (Production) / `http://localhost:5000` (Local Dev)  
**Authentication Scheme**: HTTP Bearer Authentication (`Authorization: Bearer <accessToken>`)

---

## 1. Global Integration Guidelines & Headers

### 1.1 Common Request Headers
Every authenticated request must include the JWT bearer token in the `Authorization` header. Additional optional headers provide context and concurrency protection:

| Header Name | Type | Description | Applicable Endpoints |
| :--- | :--- | :--- | :--- |
| `Authorization` | `string` (Required) | `Bearer <JWT_ACCESS_TOKEN>` | All protected endpoints |
| `Idempotency-Key` | `string` (Optional) | Client-generated UUID for retry safety | `POST /payments/create-order`, `POST /finance/invoices/:id/record-payment` |
| `X-Timezone` | `string` (Optional) | IANA Timezone string (e.g. `Asia/Kolkata`) | `GET /api/dashboard/kpi-stats` |

### 1.2 Standard Response Format
All API responses follow consistent JSON envelopes:

#### Success Response Envelope
```json
{
  "success": true,
  "message": "Operation completed successfully.",
  "data": { ... }
}
```
*(Note: Some legacy endpoints return arrays or objects directly at the root. Consult the endpoint documentation below for exact shapes).*

#### Error Response Envelope
```json
{
  "success": false,
  "message": "Detailed human-readable error description.",
  "code": "OPTIONAL_ERROR_CODE"
}
```

### 1.3 HTTP Status Codes
* `200 OK`: Request succeeded.
* `201 Created`: Resource successfully created.
* `400 Bad Request`: Payload validation failed or financial constraint violated (e.g., overpayment attempt).
* `401 Unauthorized`: Missing, expired, or invalid JWT token.
* `403 Forbidden`: User lacks required permission or organization context.
* `404 Not Found`: Target entity does not exist or belongs to another organization.
* `409 Conflict`: Idempotency collision with conflicting payload, or payment already verified with different ID.
* `500 Internal Server Error`: Server error (internal details masked).

---

## 2. Invoices Subsystem (`/finance/invoices`)

### 2.1 Create Invoice
* **Route**: `POST /finance/invoices/create`
* **Permission**: `invoices:create`
* **Description**: Creates a new invoice with line items, tax, and optional discounts.
* **Special Rule for `PAID` Status**: Directly creating an invoice as `PAID` requires the `settlement` object with documented evidence (`method`, `reference`). Otherwise create as `DRAFT` or `SENT` and record payments subsequently.

#### Request Body Schema
```json
{
  "clientId": "string (optional)",
  "clientName": "Acme Corp",
  "dueDate": "2026-12-15T00:00:00.000Z",
  "status": "DRAFT", 
  "taxRate": 18,
  "discountType": "PERCENTAGE",
  "discountValue": 10,
  "items": [
    {
      "description": "Consulting Services",
      "quantity": 10,
      "price": 1500,
      "taxRate": 18,
      "discount": 0
    }
  ],
  "settlement": {
    "method": "BANK_TRANSFER",
    "reference": "UTR987654321",
    "paidAt": "2026-11-30T10:00:00.000Z",
    "notes": "Direct bank settlement"
  }
}
```

#### Success Response (`201 Created`)
Returns the complete created Invoice object with persisted balances:
```json
{
  "id": "inv_cmr12345",
  "organizationId": "org_abc",
  "clientName": "Acme Corp",
  "subtotal": "15000.00",
  "discountAmount": "1500.00",
  "taxAmount": "2430.00",
  "totalAmount": "15930.00",
  "paidAmount": "0.00",
  "balanceDue": "15930.00",
  "status": "DRAFT",
  "dueDate": "2026-12-15T00:00:00.000Z",
  "items": [ ... ]
}
```

---

### 2.2 Record Offline / Manual Payment
* **Route**: `POST /finance/invoices/:id/record-payment`
* **Permission**: `invoices:update`
* **Headers**: `Idempotency-Key` (Optional, client UUID recommended for cash payments)
* **Description**: Records an offline settlement (Cash, Bank Transfer, Cheque) against an outstanding invoice.

#### Request Body Schema
```json
{
  "amount": 5000,
  "method": "BANK_TRANSFER",
  "reference": "TXN_7891011",
  "idempotencyKey": "uuid-v4-optional",
  "paidAt": "2026-11-30T14:30:00.000Z",
  "notes": "Partial milestone settlement"
}
```

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Payment recorded. Outstanding balance updated.",
  "data": {
    "payment": {
      "id": "pay_9876",
      "amount": 5000,
      "status": "PAID",
      "method": "RAZORPAY",
      "razorpayOrderId": "manual_order_1796..."
    },
    "invoice": {
      "id": "inv_cmr12345",
      "totalAmount": "15930.00",
      "paidAmount": "5000.00",
      "balanceDue": "10930.00",
      "status": "PARTIALLY_PAID"
    },
    "amountPaid": 5000,
    "balanceDue": 10930,
    "invoiceStatus": "PARTIALLY_PAID",
    "isFullyPaid": false,
    "isPartiallyPaid": true,
    "alreadySettled": false
  }
}
```

---

### 2.3 Update Invoice
* **Route**: `PATCH /finance/invoices/update-invoice/:id`
* **Permission**: `invoices:update`
* **Description**: Updates non-financial invoice metadata (client, due date, status). Note: Direct status change to `PAID` is blocked without payment records; status transitions are strictly validated.
* **Body**: `{ "clientName"?: string, "dueDate"?: string, "status"?: "DRAFT" | "SENT" | "OVERDUE" }`
* **Response**: Updated Invoice entity.

---

### 2.4 List Invoices
* **Route**: `GET /finance/invoices/get-invoices`
* **Permission**: `invoices:view`
* **Query Parameters**:
  - `status` (`DRAFT`, `SENT`, `PAID`, `PARTIALLY_PAID`, `OVERDUE`)
  - `reconciliationStatus` (`MATCHED`, `DISCREPANCY`, `PENDING_INVESTIGATION`)
* **Response (`200 OK`)**: Array of Invoice objects with embedded `items`.

---

### 2.5 Get Invoice by ID
* **Route**: `GET /finance/invoices/get-invoice/:id`
* **Permission**: `invoices:view`
* **Response (`200 OK`)**: Single Invoice entity with items. Returns `404` if invoice does not belong to user's organization.

---

### 2.6 Download Invoice PDF
* **Route**: `GET /finance/invoices/:id/pdf`
* **Permission**: `invoices:view`
* **Response Headers**: `Content-Type: application/pdf`, `Content-Disposition: attachment; filename=invoice-<id>.pdf`
* **Response**: Binary PDF stream. The PDF displays formatted line items, subtotal, tax breakdown, and clear totals.

---

### 2.7 Get Immutable Invoice Audit History
* **Route**: `GET /finance/invoices/history/:id` (or `GET /finance/invoices/:id/history`)
* **Permission**: `invoices:view`
* **Description**: Returns chronological, immutable audit log events (`INVOICE_CREATED`, `INVOICE_UPDATED`, `INVOICE_STATUS_CHANGED`, `INVOICE_PAYMENT_RECORDED`) with sensitive metadata scrubbed.

---

## 3. Payments Subsystem (`/payments`)

### 3.1 Create Gateway Payment Order (Razorpay)
* **Route**: `POST /payments/create-order`
* **Permission**: `payments:create` (or `invoices:update` / Admin / CEO)
* **Headers**: `Idempotency-Key` (Recommended)
* **Description**: Initializes an order with Razorpay for online checkout. Validates that requested amount does not exceed `invoice.balanceDue`.

#### Request Body
```json
{
  "invoiceId": "inv_cmr12345",
  "amount": 10930,
  "idempotencyKey": "client-uuid-optional"
}
```

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "orderId": "order_TDkIl6Qb34wEOL",
    "amount": 10930,
    "currency": "INR",
    "paymentId": "cmrq1ivov002yljgzow5xu3ry",
    "keyId": "rzp_test_xxxx"
  }
}
```

---

### 3.2 Verify Payment (Post-Checkout)
* **Route**: `POST /payments/verify`
* **Permission**: `payments:create` (or `invoices:update` / Admin / CEO)
* **Description**: Verifies Razorpay checkout signature, marks payment `PAID`, updates invoice `paidAmount` and `balanceDue`, and triggers real-time timeline notifications.

#### Request Body
```json
{
  "invoiceId": "inv_cmr12345",
  "orderId": "order_TDkIl6Qb34wEOL",
  "paymentId": "pay_TDkIl6Qb34wEOL",
  "signature": "9a01f5c3d7e8b..."
}
```

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Payment verified successfully.",
  "invoiceStatus": "PAID",
  "data": {
    "id": "cmrq1ivov002yljgzow5xu3ry",
    "amount": 10930,
    "status": "PAID",
    "paidAt": "2026-11-30T15:00:00.000Z"
  }
}
```

---

### 3.3 Process Refund (Full or Partial)
* **Route**: `POST /payments/refund`
* **Permission**: `payments:manage` (or `invoices:update` / Admin / CEO)
* **Description**: Processes a full or partial refund. Preserves `payment.amount`, tracks cumulative refunds in audit events, recalculates invoice `balanceDue`, and updates invoice status appropriately.

#### Request Body
```json
{
  "paymentId": "cmrq1ivov002yljgzow5xu3ry",
  "amount": 2500,
  "reason": "Customer cancellation of optional add-on",
  "refundId": "rfnd_optional_client_key"
}
```

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "message": "Refund processed successfully.",
  "data": {
    "payment": { "id": "cmrq1ivov002yljgzow5xu3ry", "amount": 10930, "status": "PAID" },
    "invoice": { "id": "inv_cmr12345", "paidAmount": 8430, "balanceDue": 2500, "status": "PARTIALLY_PAID" },
    "refundedAmount": 2500,
    "cumulativeRefundedAmount": 2500,
    "remainingRefundableAmount": 8430,
    "amountPaid": 8430,
    "balanceDue": 2500,
    "invoiceStatus": "PARTIALLY_PAID",
    "isFullyPaid": false,
    "isPartiallyPaid": true,
    "alreadyProcessed": false
  }
}
```

---

### 3.4 Payment Dashboard Summary
* **Route**: `GET /payments/dashboard`
* **Permission**: `payments:view` (or `invoices:view` / Admin / CEO)
* **Description**: Operational payment dashboard. Returns cash collections (net of refunds) for today, this week, and this month, plus discrepancy counts.

#### Success Response (`200 OK`)
```json
{
  "success": true,
  "data": {
    "todayRevenue": 15400,
    "weekRevenue": 82000,
    "monthRevenue": 340500,
    "pendingPayments": 3,
    "expiredPayments": 1,
    "failedPayments": 2,
    "successfulPayments": 45,
    "successRate": 93.75,
    "recoveryRate": 50,
    "reconciliationDiscrepanciesCount": 0,
    "recentPayments": [ ... ],
    "topFailedReasons": [
      { "reason": "Payment failed at Razorpay", "count": 2 }
    ]
  }
}
```

---

### 3.5 Reconcile Payment
* **Route**: `POST /payments/reconcile/:invoiceId`
* **Permission**: `payments:manage`
* **Body**: `{ "confirmGhostReset"?: boolean }`
* **Description**: Verifies payment orders against gateway records, flags discrepancies, and optionally resets orphaned ghost orders.

---

## 4. Expenses Subsystem (`/finance/expenses`)

### 4.1 Create Expense Claim
* **Route**: `POST /finance/expenses/create`
* **Permission**: `expenses:create`
* **Description**: Submits an internal expense reimbursement claim. Status starts as `PENDING`. Protected against duplicate submissions within 60 seconds.
* **Body**:
  ```json
  {
    "category": "TRAVEL",
    "amount": 1250.50,
    "description": "Client on-site travel cab fare",
    "expenseDate": "2026-11-28"
  }
  ```
* **Categories**: `TRAVEL`, `OFFICE`, `MARKETING`, `SALARY`, `OTHER`.

---

### 4.2 Expense Approval Workflow
Protected by `expenses:approve`:
* **Approve**: `PATCH /finance/expenses/approve/:id` $\rightarrow$ transitions from `PENDING` to `APPROVED`.
* **Reject**: `PATCH /finance/expenses/reject/:id` $\rightarrow$ Body: `{ "reason": "Missing receipt" }`. Rejection reason is recorded in audit history and excluded from P&L.
* **Reimburse**: `PATCH /finance/expenses/reimburse/:id` $\rightarrow$ Body: `{ "method": "BANK_TRANSFER", "reference": "UTR554433" }`. Transitions from `APPROVED` to `REIMBURSED`.
* **Reverse**: `POST /finance/expenses/reverse/:id` $\rightarrow$ Body: `{ "reason": "Disbursed to incorrect account" }`. Reverses an approved or reimbursed claim; excludes from P&L.

---

### 4.3 Expense Dashboard & Analytics
* **Dashboard Summary**: `GET /finance/expenses/dashboard`
  - Returns unified totals: `totalExpenses`, `internalExpensesTotal`, `externalExpensesTotal`, `pendingExpenses`, `approvedExpenses`, `reimbursedExpenses`, `outstandingInvoices`.
* **Category Breakdown**: `GET /finance/expenses/analytics`
* **Monthly Trends**: `GET /finance/expenses/monthly-trend`
* **Export CSV**: `GET /finance/expenses/export` (Permission: `reports:export`)

---

## 5. Financial Reporting (`/finance/reports` & `/reports`)

### 5.1 Financial Reports Endpoints
Protected by `reports:view`:
* `GET /finance/reports/pnl`: Profit and Loss summary (total revenue, unified expenses, net margin).
* `GET /finance/reports/revenue`: Breakdown of accrual revenue by customer and time period.
* `GET /finance/reports/expenses`: Detailed breakdown of operating expenses vs internal claims.
* `GET /finance/reports/cash-vs-accrual`: Direct comparison of recognized accrual revenue vs net collected cash.

### 5.2 Unified Multi-Entity Report Generator
* **Route**: `POST /reports/generate`
* **Permission**: `reports:export`
* **Request Body**:
  ```json
  {
    "entity": "invoices",
    "format": "csv"
  }
  ```
* **Supported Entities**: `invoices`, `expenses`, `leads`, `deals`, `attendance`.
* **Supported Formats**: `csv`, `pdf`.

---

## 6. Executive Dashboards & Key Metrics (`/dashboard`)

### 6.1 Consolidated KPI Stats (Key Metrics Bar)
* **Route**: `GET /api/dashboard/kpi-stats` (and `GET /dashboard/kpi-stats`)
* **Permission**: `dashboard:view`
* **Query Parameters**: `timezone` (e.g. `Asia/Kolkata`), `timezoneOffset` (minutes)
* **Description**: Returns the six key metrics shown on the central dashboard:

```json
{
  "success": true,
  "message": "Dashboard KPI statistics fetched successfully",
  "data": {
    "leadsCount": 125,
    "totalDealValue": 450000,
    "revenue": 320000,
    "overdueTasks": 8,
    "emailsSent": 340,
    "callsToday": 14
  }
}
```

### 6.2 Executive Overview Hub
* **Routes**: `GET /dashboard`, `GET /dashboard/overview`, `GET /dashboard/hub`
* **Permission**: `dashboard:view`
* **Description**: Complete command center payload with summary metrics, user's open tasks, CRM pipeline, deals at risk, attention items, and real-time activity feed.

---

## 7. Employee Self-Service Payslips (`/hr/payslips`)

### 7.1 View My Payslips (Self-Service)
* **Route**: `GET /hr/payslips/my-payslips`
* **Authentication**: Required (No special HR permission needed; scoped strictly to authenticated employee profile)
* **Response**: List of personal payslips with salary, allowances, deductions, and download link.

### 7.2 Download My Payslip PDF
* **Route**: `GET /hr/payslips/my-payslips/:id/download`
* **Response**: Binary PDF stream. Protected by intra-organizational privacy (employees cannot download other employees' payslips).

---

## 8. Frontend UI/UX Recommendations & Best Practices

1. **Balance Due Presentation**: Always display `balanceDue` alongside `totalAmount` and `paidAmount`. When `balanceDue === 0`, render the badge as **PAID** (green). When `paidAmount > 0` and `balanceDue > 0`, render as **PARTIALLY PAID** (amber).
2. **Idempotency on Payment Submission**: In payment and offline settlement forms, generate a `crypto.randomUUID()` when the modal opens and pass it in the `Idempotency-Key` header. If network times out, retrying with the same key guarantees safe replay without double deduction.
3. **Overpayment Pre-validation**: In payment dialogs, disable the "Submit" button if `inputAmount > invoice.balanceDue`.
4. **Binary PDF Downloads**: When calling `/pdf` or `/download` endpoints, ensure your HTTP client uses `responseType: 'blob'`, and trigger file download via an object URL (`window.URL.createObjectURL(blob)`).
5. **Reconciliation Warnings**: If `reconciliationDiscrepanciesCount > 0` on `GET /payments/dashboard`, display an alert banner directing finance administrators to review mismatched transactions.
