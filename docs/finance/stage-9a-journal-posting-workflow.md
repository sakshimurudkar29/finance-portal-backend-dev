# STAGE 9A: JOURNAL POSTING WORKFLOW & ACCOUNTING EVENT MAPPINGS (FINAL SPECIFICATION)

**Document Version**: 2.2.0  
**Status**: ARCHITECTURAL DESIGN SPECIFICATION (READ-ONLY)  
**Authors**: Senior Financial Systems Architect, Chartered Accountant Accounting Systems Designer  
**Last Revised**: November 30, 2026  

---

## 1. Revision History & Audit Corrections

| Version | Date | Original Design Issue / Audit Gap | Correction Made | Reason / Accounting Standard | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1.0.0** | Nov 30, 2026 | Initial Draft | Baseline event mappings | Initial draft | Superseded |
| **2.0.0** | Nov 30, 2026 | **Defect 1**: Refund treated as `Dr. AR, Cr. Bank`<br>**Defect 2**: Invoiced = earned revenue<br>**Defect 3**: Generic single GST account | Restructured into 7 refund scenarios, added Deferred Revenue (`2300`), separated jurisdictional CGST/SGST/IGST | Ind AS 115, CGST Act 2017, receivable aging integrity | Superseded |
| **2.1.0** | Nov 30, 2026 | **Audit Refinement 1**: Revenue recognition treated as invoice issuance rule<br>**Audit Refinement 2**: GST on advances ambiguity<br>**Audit Refinement 3**: Premature refund journal posting before gateway settlement | • Integrated multi-stage refund lifecycle.<br>• Fully separated Billing, Delivery, and Recognition under Ind AS 115.<br>• Clarified Services vs Goods advance GST under Notification No. 66/2017-CT & Section 13(2). | Ind AS 115 / IFRS 15, Indian CGST Act 2017, Gateway Settlement Lifecycle | Superseded |
| **2.2.0** | Nov 30, 2026 | **Technical Consistency 1**: Linear sequence incorrectly placed FAILED after PROCESSED; delayed Credit Note accounting until cash payout.<br>**Technical Consistency 2**: Missing explicit idempotency keys and state transition guards. | • Modeled non-linear State Machine (`SUBMITTED -> FAILED`, `PROCESSED -> REVERSED`).<br>• Decoupled Credit Note accounting (recognized at `AUTHORIZED`) from cash payout (settled at `PROCESSED`).<br>• Specified exact idempotency keys and journal triggers for each accounting event. | Accrual Accounting Invariants, Statutory Credit Note Standards, Payment Gateway Mechanics | **FINAL APPROVED SPECIFICATION** |

---

## 2. Centralized Journal Posting Engine Architecture

To guarantee absolute financial integrity, journal entries must **never be created or posted directly by individual controllers or route handlers**. Instead, all accounting entries must pass through a centralized, hardened service: `JournalPostingService`.

### 2.1 The 15 Mandatory Accounting Invariants

Every journal entry processed by the system must satisfy all 15 invariants before it is committed to PostgreSQL:

1. **Zero-Sum Balance ($\sum \text{Debits} == \sum \text{Credits}$)**: Sum of debits must equal sum of credits within $0.0000$ tolerance.
2. **Minimum Line Cardinality ($\ge 2$ Lines)**: Every journal entry must contain at least two valid journal lines.
3. **Mutual Exclusivity of Debit/Credit**: A single `JournalLine` cannot have both `debitAmount > 0` and `creditAmount > 0`. One side must be strictly positive and the other zero.
4. **No Negative Values**: Debit and credit amounts cannot be negative. Reductions are represented on the opposite side.
5. **Physical Immutability of Posted Entries**: Once a journal entry has `status: "POSTED"`, its header, lines, dates, and amounts **can never be updated or deleted** (enforced by PostgreSQL triggers).
6. **Reversal-Only Corrections**: Erroneous transactions must be corrected exclusively by generating a new, mirror-image reversing journal entry linked via `reversalOfId`.
7. **Idempotent Generation**: Duplicate source transactions must never generate duplicate journal entries. Enforced via database-backed `idempotencyKey`.
8. **Concurrency Safety**: High-concurrency postings on the same account or organization are serialized via interactive database transactions and sequential generators.
9. **All-or-Nothing Atomicity**: Header creation, line insertion, and operational entity updates execute within a single Prisma `$transaction`.
10. **Zero Floating-Point Drift**: Calculations are executed exclusively using `Decimal.js` fixed-point decimal arithmetic via [money.ts](file:///d:/Development/Project/work/src/shared/utils/money.ts).
11. **RBAC & Authority Verification**: Only authorized actors with valid permissions (`ledger:journals:post`) or verified system coordinators can execute postings.
12. **Closed Period Protection**: Journals with a `postingDate` in a `CLOSED` or `LOCKED` accounting period are strictly rejected.
13. **Strict Multi-Tenant Isolation**: Composite database relations enforce that every account, line, and period belongs to the verified `organizationId`.
14. **Active Account Verification**: Only accounts with `isActive: true` may be used in newly created journal entries.
15. **Consistent Total Derivation**: Header `totalDebit` and `totalCredit` are derived strictly by summing line items.

---

## 3. Revenue Recognition Architecture (Ind AS 115 / IFRS 15 / ASC 606)

Revenue recognition is fundamentally decoupled from invoice generation. Under modern accounting standards, revenue is recognized **when the performance obligation is satisfied**, not merely when an invoice is printed or emailed.

```mermaid
flowchart TD
    Billing["Commercial Action: Invoice Generated"] --> Decision{"Is Performance Obligation Satisfied?"}
    Decision -- "YES (Services Already Delivered)" --> Earned["1. Recognize Earned Revenue (4000/4100)"]
    Decision -- "NO (Advance Invoiced Before Delivery)" --> Deferred["2. Credit Deferred / Unearned Revenue (2300)"]
    Deferred --> Satis["Service Delivered Progressively"]
    Satis --> Release["3. Debit Deferred Revenue (2300)<br>Credit Earned Revenue (4000)"]
```

### 3.1 Four Core Revenue Recognition Patterns

#### Pattern 1: Services Delivered Prior to Invoicing (Time & Materials Post-Billing)
* **Trigger**: Invoice issued for completed services.
* **Idempotency Key**: `INV-EARNED-{organizationId}-{invoiceId}`
* **Entry**:
  - `Dr. 1100 Accounts Receivable` ₹ 118,000.00
  - `Cr. 4000 General Service Revenue` ₹ 100,000.00 (Earned Revenue)
  - `Cr. 2210 Output CGST Payable` ₹ 9,000.00
  - `Cr. 2220 Output SGST Payable` ₹ 9,000.00

#### Pattern 2: Advance Invoicing Before Service Delivery (Annual SaaS / Retainer)
* **Step 1: Advance Invoice Issued**:
  - **Idempotency Key**: `INV-ADV-{organizationId}-{invoiceId}`
  - `Dr. 1100 Accounts Receivable` ₹ 118,000.00
  - `Cr. 2300 Deferred / Unearned Revenue` ₹ 100,000.00 (Liability)
  - `Cr. 2210 Output CGST Payable` ₹ 9,000.00
  - `Cr. 2220 Output SGST Payable` ₹ 9,000.00
* **Step 2: Progressive Monthly Delivery (Month 1 of 12 = ₹ 8,333.33)**:
  - **Idempotency Key**: `REV-AMORT-{organizationId}-{invoiceId}-{periodNumber}`
  - `Dr. 2300 Deferred / Unearned Revenue` ₹ 8,333.33
  - `Cr. 4000 General Service Revenue` ₹ 8,333.33 (Earned Revenue)

#### Pattern 3: Customer Advance Received Before Invoice Issuance
* **Step 1: Customer Deposits Advance of ₹ 50,000**:
  - **Idempotency Key**: `ADV-REC-{organizationId}-{paymentId}`
  - `Dr. 1020 Operating Bank Account` ₹ 50,000.00
  - `Cr. 2110 Customer Advances Liability` ₹ 50,000.00
* **Step 2: Invoice Subsequently Issued and Advance Knocked Off**:
  - **Idempotency Key**: `ADV-APPLY-{organizationId}-{invoiceId}-{paymentId}`
  - `Dr. 2110 Customer Advances Liability` ₹ 50,000.00
  - `Cr. 1100 Accounts Receivable` ₹ 50,000.00

#### Pattern 4: Progressive Milestone Delivery
* **Trigger**: Formal milestone acceptance signed off by client.
* **Idempotency Key**: `MILESTONE-{organizationId}-{contractId}-{milestoneNumber}`
* **Entry**:
  - `Dr. 2300 Deferred / Unearned Revenue` ₹ Milestone Base Amount
  - `Cr. 4100 Consulting Income` ₹ Milestone Base Amount

---

## 4. Indian GST Statutory Context for Advances (B-02)

### 4.1 Goods vs. Services Exemption Rules
* **Supply of Goods**: Under **Notification No. 66/2017-Central Tax**, advances received for the supply of goods are **exempt** from GST at the time of receipt. GST is payable only upon invoice issuance.
* **Supply of Services**: Under **Section 13(2) of the CGST Act 2017**, Time of Supply is the date of invoice or date of payment receipt, whichever is earlier. Therefore, advances received for **services** attract GST immediately upon receipt.

### 4.2 Statutory Vouchers and Reconciliation
1. **Receipt Voucher (Section 31(3)(d))**: Issued upon receiving advance for taxable services. If rate of tax is not determinable, 18% is applied. If place of supply is not determinable, inter-state supply (IGST) is treated.
2. **Refund Voucher (Section 31(3)(e))**: Issued if advance was received, tax paid, and subsequent supply does not take place.
3. **Adjustment against Final Tax Invoice**: Advance GST liability is credited against the final tax invoice, avoiding double taxation.
4. **Security Deposits**: Proviso to Section 2(31) establishes that refundable security deposits not applied as consideration do not attract GST.

---

## 5. Non-Linear Refund State Machine & Event Accounting

The refund lifecycle is modeled as a non-linear state machine with explicit branching for successful settlements, gateway failures, and genuine subsequent reversals:

```mermaid
stateDiagram-v2
    [*] --> REQUESTED: User initiates refund in portal
    REQUESTED --> AUTHORIZED: Manager approves refund / Credit Note issued
    REQUESTED --> VOID: Request rejected / cancelled
    
    AUTHORIZED --> SUBMITTED: API dispatch to Razorpay
    
    SUBMITTED --> PROCESSED: Webhook confirms settlement
    SUBMITTED --> FAILED: Gateway error / Bank bounce
    
    PROCESSED --> REVERSED: Dispute won / Chargeback reversed
    
    FAILED --> [*]: Failure state
    VOID --> [*]: Voided state
    REVERSED --> [*]: Reversal completed
    PROCESSED --> [*]: Final settlement completed
```

### 5.1 State Machine Transitions & Validation Rules

| Current State | Event Trigger | Next State | Action / Invariant Enforcement |
| :--- | :--- | :--- | :--- |
| **`REQUESTED`** | Manager review & approval | **`AUTHORIZED`** | Issues Credit Note. Posts Credit Note accounting entry. Generates `creditNoteId`. |
| **`REQUESTED`** | Rejection / cancellation | **`VOID`** | Marks request void. Zero accounting impact. |
| **`AUTHORIZED`** | Gateway API call dispatched | **`SUBMITTED`** | Transmits refund payload to Razorpay. Tracks gateway `refundId`. |
| **`SUBMITTED`** | Gateway webhook `refund.processed` | **`PROCESSED`** | Posts cash disbursement journal. Extinguishes `2150 Customer Refund Payable`. |
| **`SUBMITTED`** | Gateway webhook `refund.failed` | **`FAILED`** | Banking bounce / card closed. Payout did not occur. Liability remains in `2150`. |
| **`PROCESSED`** | Dispute won / Chargeback recovery | **`REVERSED`** | Genuine subsequent clawback. Posts reversal journal restoring Gateway Clearing. |

> [!CAUTION]
> **Prohibited Transitions Enforced by Validation**:
> - `REQUESTED -> PROCESSED` (Cannot bypass authorization and submission).
> - `PROCESSED -> FAILED` (A completed payout cannot fail).
> - `FAILED -> PROCESSED` (A failed payout cannot settle; requires a fresh refund attempt).
> - `REVERSED -> ANY` (Reversed is permanently terminal).

---

## 6. The 7 Commercial Refund & Credit Note Scenarios

### Scenario A: Customer Payment Refunded Without Cancelling Invoice (Overpayment / Duplicate Deposit)
* **Context**: Client accidentally paid twice or overpaid by ₹ 10,000. Invoice remains valid and settled.
* **Accounting Reality**: Accounts Receivable is **NOT** debited. The overpayment was held in `Customer Advances Liability (2110)`.
* **Credit Note Required**: **No**.
* **Accounting Event**: Triggered at `PROCESSED`.
* **Idempotency Key**: `REF-OVERPAY-{organizationId}-{refundId}`

| Account Code | Account Name | Debit (INR) | Credit (INR) | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **2110** | Customer Advances Liability | `10,000.00` | `0.00` | Extinguish overpayment liability |
| **1020** | Operating Bank Account | `0.00` | `10,000.00` | Cash outflow from bank |

---

### Scenario B: Customer Invoice Cancelled Before Payment
* **Context**: Invoice of ₹ 118,000 (₹ 100,000 + 18% GST) was issued (`SENT`), but client cancelled the order before paying.
* **Accounting Reality**: No cash moves. Outstanding AR is cancelled, and recognized revenue and tax liabilities reversed via a formal **Credit Note**.
* **Credit Note Required**: **Yes** (Statutory credit note under Section 34 of CGST Act).
* **Accounting Event**: Triggered at Credit Note issuance.
* **Idempotency Key**: `CN-CANCEL-{organizationId}-{creditNoteId}`

| Account Code | Account Name | Debit (INR) | Credit (INR) | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **4950** | Sales Returns & Allowances (Contra-Rev) | `100,000.00` | `0.00` | Reverse unearned/recognized billing |
| **2210** | Output CGST Payable | `9,000.00` | `0.00` | Reverse Central GST liability |
| **2220** | Output SGST Payable | `9,000.00` | `0.00` | Reverse State GST liability |
| **1100** | Accounts Receivable (A/R) | `0.00` | `118,000.00` | Cancel customer receivable |

---

### Scenario C: Customer Invoice Partially Refunded After Settlement (Dissatisfaction / Allowance)
* **Context**: Client paid ₹ 118,000 in full. Later, company agreed to refund ₹ 23,600 (₹ 20,000 base + ₹ 3,600 GST).
* **Accounting Reality**: Accounts Receivable is **NOT** debited (customer owes nothing!). A Credit Note is issued, creating a refund payable, which is settled by cash.
* **Credit Note Required**: **Yes**.
* **Step 1: Credit Note Issuance (At `AUTHORIZED`)**:
  - **Idempotency Key**: `CN-ALLOWANCE-{organizationId}-{creditNoteId}`

| Account Code | Account Name | Debit (INR) | Credit (INR) | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **4950** | Sales Returns & Allowances | `20,000.00` | `0.00` | Recognize revenue deduction |
| **2210** | Output CGST Payable | `1,800.00` | `0.00` | Reduce CGST liability |
| **2220** | Output SGST Payable | `1,800.00` | `0.00` | Reduce SGST liability |
| **2150** | Customer Refund Payable | `0.00` | `23,600.00` | Liability owed to customer |

* **Step 2: Cash / Bank Disbursement (At `PROCESSED`)**:
  - **Idempotency Key**: `REF-SETTLE-{organizationId}-{refundId}`

| Account Code | Account Name | Debit (INR) | Credit (INR) | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **2150** | Customer Refund Payable | `23,600.00` | `0.00` | Clear refund liability |
| **1020** | Operating Bank Account | `0.00` | `23,600.00` | Bank disbursement to customer |

---

### Scenario D: Customer Credit Note Issued Against Existing Open Invoice
* **Context**: Customer has an open unpaid invoice of ₹ 118,000. A discount/allowance credit note of ₹ 11,800 is applied.
* **Credit Note Required**: **Yes**.
* **Accounting Reality**: No cash moves. Accounts Receivable is directly credited.
* **Idempotency Key**: `CN-OPEN-INV-{organizationId}-{creditNoteId}`

| Account Code | Account Name | Debit (INR) | Credit (INR) | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **4900** | Trade Discounts / Allowances | `10,000.00` | `0.00` | Price concession |
| **2210** | Output CGST Payable | `900.00` | `0.00` | GST adjustment on concession |
| **2220** | Output SGST Payable | `900.00` | `0.00` | GST adjustment on concession |
| **1100** | Accounts Receivable (A/R) | `0.00` | `11,800.00` | Reduce outstanding AR balance |

---

### Scenario E: Payment Gateway Refund After Gateway Settlement Occurred
* **Context**: Customer paid ₹ 10,000 via Razorpay. Razorpay already settled funds to company bank account. Company initiates ₹ 10,000 refund in Razorpay Dashboard.
* **Accounting Reality**: Razorpay deducts ₹ 10,000 from the company's future settlement batch or linked bank account.
* **Timing**: Posted when webhook reports `PROCESSED`.
* **Idempotency Key**: `REF-GW-DEDUCT-{organizationId}-{refundId}`

| Account Code | Account Name | Debit (INR) | Credit (INR) | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **2150** | Customer Refund Payable | `10,000.00` | `0.00` | Settle refund commitment |
| **1030** | Undeposited / Gateway Clearing | `0.00` | `10,000.00` | Gateway balance deducted |

---

### Scenario F: Gateway Refund Failed / Bank Rejection (`FAILED`)
* **Context**: Refund submitted to gateway fails (e.g. customer's bank card closed).
* **Accounting Reality**: Payout failed. Cash did not leave. The previously recognized liability in `2150 Customer Refund Payable` remains outstanding.
* **Action**:
  - If client requests store credit instead:
    - `Dr. 2150 Customer Refund Payable` ₹ 10,000.00
    - `Cr. 2110 Customer Advances Liability` ₹ 10,000.00
    - **Idempotency Key**: `REF-FAIL-CREDIT-{organizationId}-{refundId}`
  - If Credit Note was completely rescinded:
    - Post mirror reversal entry of the Step 1 Credit Note linked via `reversalOfId`.

---

### Scenario G: Subsequent Dispute Recovery / Chargeback Clawback (`REVERSED`)
* **Context**: Refund previously processed; merchant subsequently wins bank dispute or gateway recovers funds.
* **Accounting Reality**: Gateway re-credits the recovered funds back to merchant clearing.
* **Idempotency Key**: `REF-REV-{organizationId}-{refundId}`

| Account Code | Account Name | Debit (INR) | Credit (INR) | Rationale |
| :--- | :--- | :---: | :---: | :--- |
| **1030** | Undeposited / Gateway Clearing | `10,000.00` | `0.00` | Recovered cash asset |
| **2150** | Customer Refund Payable | `0.00` | `10,000.00` | Re-open liability or dispute recovery |

---

## 7. Complete 19-Event Accounting Mapping Directory

| # | Commercial Event | Trigger & Source | Debit Account | Credit Account | Tax Impact | Reversal Strategy |
| :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Invoice Issued (Earned)** | `POST /invoices/create` (`SENT`) | `1100 Accounts Receivable` | `4000 Revenue`<br>`2210/2220 Output GST` | Output GST recognized | Credit Note issued |
| **2** | **Invoice Issued (Advance)** | `POST /invoices/create` (Advance flag) | `1100 Accounts Receivable` | `2300 Deferred Revenue`<br>`2210/2220 Output GST` | Output GST recognized | Credit Note issued |
| **3** | **Revenue Recognized (Amortized)** | Milestone / Monthly release job | `2300 Deferred Revenue` | `4000 Earned Revenue` | None (Tax previously booked) | Counter journal entry |
| **4** | **Customer Advance Received** | Gateway / Bank deposit before invoice | `1020 Bank` / `1030 Gateway` | `2110 Customer Advances` | Advance tax receipt voucher | Refund advance |
| **5** | **Gateway Payment Captured** | `POST /payments/verify` | `1030 Gateway Clearing` | `1100 Accounts Receivable` | None | Gateway refund |
| **6** | **Gateway Bank Payout** | Gateway settlement batch webhook | `1020 Bank`<br>`6900 Gateway Fees` | `1030 Gateway Clearing` | Input GST on gateway fee | Reconcile discrepancy |
| **7** | **Offline Payment (Cheque/NEFT)** | `POST /invoices/:id/record-payment` | `1020 Operating Bank` | `1100 Accounts Receivable` | None | Mirror-image reversal |
| **8** | **Partial Payment Received** | `POST /invoices/:id/record-payment` | `1020 Operating Bank` | `1100 Accounts Receivable` | None | Mirror-image reversal |
| **9** | **Credit Note Issued (Sales Return)**| Refund `AUTHORIZED` or Credit Note | `4950 Sales Returns`<br>`2210/2220 Output GST` | `2150 Customer Refund Payable` | Output GST credited back | Cancel credit note |
| **10** | **Refund Cash Settlement** | Refund `PROCESSED` (webhook) | `2150 Customer Refund Payable` | `1020 Bank` / `1030 Gateway` | None (Tax booked on CN) | Reversal entry on dispute |
| **11** | **External Expense Ingested** | `ingestExternalExpense()` bank feed | `6200 Office / IT Expense` | `1020 Operating Bank` | If tax invoice available | Reversal entry |
| **12** | **Employee Claim Approved** | `PATCH /expenses/approve/:id` | `6100 Travel Expense` | `2050 AP Reimbursements` | None (Claim level) | `EXPENSE_REJECTED` |
| **13** | **Employee Claim Reimbursed** | `PATCH /expenses/reimburse/:id` | `2050 AP Reimbursements` | `1020 Operating Bank` | None | Reverse disbursement |
| **14** | **Expense Reversal** | `POST /expenses/reverse/:id` | `1020 Bank` / `2050 AP` | `6100 Travel Expense` | None | Reverse counter-entry |
| **15** | **Vendor Bill Created (Future)** | Future `POST /vendor-bills` | `6xxx Expense`<br>`13xx Input GST (ITC)` | `2000 Accounts Payable` | Input Tax Credit recognized | Vendor credit note |
| **16** | **Vendor Bill Paid (Future)** | Future `POST /vendor-payments` | `2000 Accounts Payable` | `1020 Operating Bank` | None | Void payment |
| **17** | **Payroll Accrued (Future)** | Future `POST /payroll/run` | `6010 Salaries Expense` | `2250 TDS Payable`<br>`2100 Net Salaries` | Statutory withholding | Reversal payroll run |
| **18** | **Salary Paid (Future)** | Future `POST /payroll/disburse` | `2100 Net Salaries` | `1020 Operating Bank` | None | Reverse payout |
| **19** | **Month-End GST Netting** | Statutory tax close job | `2210/2220 Output GST` | `1310/1320 Input GST`<br>`1020 Bank (Challan)` | Clears monthly tax | Adjustment entry |
