# STAGE 9A: GENERAL LEDGER ARCHITECTURE & ACCOUNTING BLUEPRINT (FINAL SPECIFICATION)

**Document Version**: 2.2.0  
**Status**: ARCHITECTURAL PLANNING & DESIGN SPECIFICATION (READ-ONLY)  
**Target System**: Zyoris Finance Portal Backend  
**Authors**: Senior ERP Backend Architect, Chartered Accountant Financial Systems Architect, Database Designer, Financial Audit Specialist  
**Last Revised**: November 30, 2026  

---

## 1. Revision History & Audit Corrections

| Version | Date | Original Design Defect / Audit Gap | Correction Made | Reason / Accounting Standard | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1.0.0** | Nov 30, 2026 | Initial Stage 9A Draft | Initial blueprint created | Baseline draft | Superseded |
| **2.0.0** | Nov 30, 2026 | **Defect 1**: Refund treated as `Dr. AR, Cr. Bank`<br>**Defect 2**: Assumed invoiced = earned revenue<br>**Defect 3**: Generic single GST account (`2200`)<br>**Defect 4**: Incomplete opening balance migration<br>**Defect 5**: App-level only multi-tenancy | Restructured into 7 refund flows, added Deferred Revenue (`2300`), split CGST/SGST/IGST, designed 12-point Balance Sheet opening protocol, added composite DB keys | Ind AS 115, CGST Act, statutory audit standards, and DB-level tenant isolation | Superseded |
| **2.1.0** | Nov 30, 2026 | **Audit Refinement B-01**: Invoiced revenue treated as universal rule<br>**Audit Refinement B-02**: Ambiguity on GST on advances<br>**Audit Refinement 3**: Refund timing premature before gateway settlement<br>**Audit Refinement 4**: Risk of `3999 Suspense` becoming permanent equity plug<br>**Audit Refinement 5**: DB trigger immutability incomplete on `JournalLine`<br>**Audit Refinement B-06**: Cutover date options evaluated against Nov 30, 2026 | • Formally separated Billing, Obligation Satisfaction, and Recognition under Ind AS 115.<br>• Clarified Services vs Goods advance GST under Notification No. 66/2017-CT & Section 13(2).<br>• Structured 6-stage refund lifecycle; entries posted only upon verified settlement.<br>• Mandated CFO sign-off, 30–60 day sunset, and cutover blocking on `3999 Suspense`.<br>• Upgraded triggers to block `INSERT`, `UPDATE`, and `DELETE` on lines of posted journals.<br>• Evaluated candidate cutover dates. | Ind AS 115 / IFRS 15, Indian CGST Act 2017, Statutory Audit Standards, PostgreSQL DB Security | Superseded |
| **2.2.0** | Nov 30, 2026 | **Technical Consistency 1**: Refund state machine was linear; FAILED placed after PROCESSED; delayed Credit Note accounting.<br>**Technical Consistency 2**: Immutability triggers missed material fields (description, dates, source, metadata).<br>**Technical Consistency 3**: Actor isolation (`createdById`, `approvedById`) lacked database-enforced tenant proof.<br>**Technical Consistency 4**: Terminology error calling Jan 1 "India Q4"; cutover finalized prematurely. | • Restructured Refund State Machine with proper branching (`SUBMITTED -> FAILED`, `PROCESSED -> REVERSED`); decoupled Credit Note accounting from cash payout.<br>• Hardened triggers guarding all material fields, descriptions, dates, metadata, and status locks.<br>• Designed DB-enforced actor tenant isolation via `OrganizationMembership` composite foreign keys and `CHECK (created_by_id <> approved_by_id)`.<br>• Corrected date terminology (Jan 1 is Q3 of Indian fiscal year); retained all dates as candidates pending business approval. | Financial State Machines, Statutory Accrual Standards, PostgreSQL Engine Security, Multi-Tenant Relational Proof | **FINAL APPROVED SPECIFICATION** |

---

## 2. Executive Summary & Architectural Overview

The Zyoris Finance Portal operates as a mathematically verified, multi-tenant billing and transactional engine. Through Stages 1 to 8, operational modules (Invoices, Payments, Refunds, Expenses, Payslips) were verified across 324 automated tests with zero TypeScript errors.

Stage 9 introduces a production-grade, multi-tenant **double-entry General Ledger (GL)**. The General Ledger provides an auditable, immutable double-entry recording of every commercial transaction while allowing existing operational workflows (`Invoice`, `Payment`, `Expense`) to continue operating seamlessly without API breakage.

```mermaid
flowchart TD
    subgraph OperationalLayer ["Operational Transaction Layer (Stages 1-8)"]
        Inv["Customer Invoices (AR)"]
        Pay["Payment & Gateway Settlement"]
        Ref["Refund State Machine (Requested to Processed/Failed/Reversed)"]
        Exp["Expense Feeds & Employee Claims"]
    end

    subgraph AccountingBridge ["Event Accounting Adapter (Stage 9D)"]
        EventDispatcher["Transactional Event Interceptor"]
        JournalBuilder["Accounting Rule Engine / Event Mapper"]
        PolicyCheck["Tenant Policy Resolver (Ind AS 115, GST)"]
    end

    subgraph GeneralLedgerCore ["Double-Entry General Ledger Core (Stage 9B & 9C)"]
        COA["Chart of Accounts (Tenant-Scoped)"]
        PeriodMgr["Accounting Period Manager (Open / Closed / Locked)"]
        PostingService["Centralized Journal Posting Engine"]
        Journals[("JournalEntry (Header - Comprehensive Immutability Triggers)")]
        Lines[("JournalLine (Debits & Credits - Line Immutability Triggers)")]
    end

    subgraph ReportingLayer ["Financial Intelligence Layer (Stage 9E)"]
        TB["Trial Balance (Zero-Sum Validation)"]
        BS["Balance Sheet (Assets = Liab + Equity)"]
        PnL["Profit & Loss Statement (Earned Revenue vs Expense)"]
        GLRep["General Ledger & Account Details"]
    end

    Inv --> EventDispatcher
    Pay --> EventDispatcher
    Ref --> EventDispatcher
    Exp --> EventDispatcher

    EventDispatcher --> PolicyCheck
    PolicyCheck --> JournalBuilder
    JournalBuilder --> PostingService

    PostingService --> COA
    PostingService --> PeriodMgr
    PostingService --> Journals
    Journals --> Lines

    Lines --> TB
    Lines --> BS
    Lines --> PnL
    Lines --> GLRep
```

---

## 3. Part A – Existing Backend Architecture Audit & Reuse Matrix

| Category | Existing Implementation (Stages 1–8) | Proposed General Ledger Implementation (Stage 9) | Architectural Interaction & Isolation |
| :--- | :--- | :--- | :--- |
| **Multi-Tenancy** | `Organization` model (`id`, `cuid`), `applyOrgScopeMiddleware` in Prisma | Composite foreign keys (`[organizationId, id]`) across all ledger models | Database-enforced isolation; cross-tenant referencing blocked at SQL level. |
| **Identity & Actors** | `User` model, JWT claims (`userId`, `organizationId`, `role`), `OrganizationMembership` | `createdById`, `approvedById` linked to `OrganizationMembership[organizationId, userId]` | Database-enforced tenant matching for makers and checkers; cross-tenant approvals blocked at SQL level. |
| **Monetary Precision** | `Decimal.js` encapsulated in [money.ts](file:///d:/Development/Project/work/src/shared/utils/money.ts) | Identical monetary utilities used for all GL calculations | Eliminates IEEE-754 floating-point drift; enforces zero-sum balancing ($\sum D = \sum C$). |
| **Customer Billing** | `Invoice`, `InvoiceItem` with persisted `totalAmount`, `paidAmount`, `balanceDue` | Mapped to Accounts Receivable, Deferred Revenue, Earned Revenue, and GST Liabilities | Operational invoice operations remain unchanged; accounting adapter emits live journals. |
| **Settlement & Gateway** | `Payment`, `PaymentEvent` (Razorpay order & offline settlements) | Mapped to Cash/Bank, Gateway Clearing, and Accounts Receivable | Payments extinguish AR and debit Bank or Gateway Clearing accounts. |
| **Refunds & Disputes** | Non-destructive `Payment.amount`, cumulative refund tracking | Non-linear State Machine mapped to Credit Notes, Sales Returns, Refund Payable, and Bank | Decouples Credit Note recognition from gateway cash settlement. |
| **Expenses & Claims** | External `Expense` and employee `FinanceExpense` (`PENDING`, `APPROVED`, `REIMBURSED`) | Mapped to Operating Expenses, AP Reimbursements, and Bank | Approved and reimbursed claims generate verified dual-sided entries. |
| **Security & RBAC** | `requireAuth`, `requireOrganization`, `requirePermission` | 8 new granular permissions (`ledger:journals:post`, `ledger:periods:manage`) | Plugs directly into existing permission middleware. |
| **Sensitive Redaction** | `AuditLog` table with centralized [metadataScrubber.ts](file:///d:/Development/Project/work/src/shared/utils/metadataScrubber.ts) | Scrubbed metadata recorded for manual journal entries and posted events | Zero leakage of credit card numbers, authorization headers, or access tokens. |

---

## 4. Part B – Chart of Accounts (COA) Architectural Blueprint

### 4.1 Account Classification Hierarchy

Every account belongs to one of the five canonical accounting classifications:

```mermaid
classDiagram
    class AccountType {
        <<enumeration>>
        ASSET
        LIABILITY
        EQUITY
        REVENUE
        EXPENSE
    }
    class NormalBalance {
        <<enumeration>>
        DEBIT
        CREDIT
    }
    class Account {
        +String id
        +String organizationId
        +String accountCode
        +String accountName
        +AccountType accountType
        +String accountSubType
        +String parentAccountId
        +NormalBalance normalBalance
        +Boolean isSystemAccount
        +Boolean isActive
    }
    Account --> AccountType
    Account --> NormalBalance
    Account --> Account : parentAccount
```

1. **ASSET (1000–1999)**: Normal Balance = **DEBIT**. (Bank, Cash, Undeposited Gateway Clearing, Accounts Receivable, Input GST ITC, Fixed Assets).
2. **LIABILITY (2000–2999)**: Normal Balance = **CREDIT**. (Accounts Payable, Employee Reimbursements Payable, Output CGST/SGST/IGST Payable, Customer Advances, Deferred Revenue, Customer Refund Payable).
3. **EQUITY (3000–3999)**: Normal Balance = **CREDIT**. (Share Capital, Retained Earnings, Opening Balance Equity, Unreconciled Opening Suspense).
4. **REVENUE (4000–4999)**: Normal Balance = **CREDIT**. (Service Revenue, Software Sales, Consulting Income, Sales Returns & Allowances [Debit Contra-Revenue], Trade Discounts [Debit Contra-Revenue]).
5. **EXPENSE (5000–6999)**: Normal Balance = **DEBIT**. (Cost of Goods Sold 5000, Salaries 6010, Travel 6100, Hosting 6200, Marketing 6300, Gateway Fees 6900).

### 4.2 Multi-Tenant Account Rules & Deletion Locks
* **Tenant Scoping**: Account codes are unique per organization: `@@unique([organizationId, accountCode])`.
* **Database Constraint**: `Account` enforces composite uniqueness `@@unique([organizationId, id])` so journal lines can bind directly to the tenant's account.
* **System Accounts (`isSystemAccount: true`)**: Seeded automatically during organization onboarding (e.g. Accounts Receivable `1100`, Output GST `2210/2220/2230`, Retained Earnings `3100`, Deferred Revenue `2300`, Customer Advances `2110`, Refund Payable `2150`). System accounts cannot be deleted, deactivated, or have their `accountType` altered.
* **Deletion Protection**: An account referenced by any posted `JournalLine` **can never be deleted** (enforced by PostgreSQL `ON DELETE RESTRICT`). Accounts no longer in use may only be deactivated (`isActive: false`).

### 4.3 Standard Chart of Accounts Master Template

| Code | Account Name | Type | Sub-Type | Normal Bal. | System | Description / Purpose |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| **1010** | Cash on Hand | ASSET | CashAndCashEquivalents | DEBIT | No | Physical petty cash funds |
| **1020** | Operating Bank Account | ASSET | CashAndCashEquivalents | DEBIT | **Yes** | Primary business bank account |
| **1030** | Undeposited / Gateway Clearing | ASSET | CashAndCashEquivalents | DEBIT | **Yes** | Funds held by Razorpay awaiting bank payout |
| **1100** | Accounts Receivable (A/R) | ASSET | AccountsReceivable | DEBIT | **Yes** | Legitimate customer receivables from invoices |
| **1200** | Prepaid Expenses | ASSET | OtherCurrentAssets | DEBIT | No | Prepayments for software, rent, insurance |
| **1310** | Input CGST Receivable (ITC) | ASSET | TaxAsset | DEBIT | **Yes** | Central GST input credit from vendor bills |
| **1320** | Input SGST Receivable (ITC) | ASSET | TaxAsset | DEBIT | **Yes** | State GST input credit from vendor bills |
| **1330** | Input IGST Receivable (ITC) | ASSET | TaxAsset | DEBIT | **Yes** | Integrated GST input credit from inter-state bills |
| **1500** | Office Equipment & Computers | ASSET | FixedAssets | DEBIT | No | Capitalized hardware assets |
| **1590** | Accumulated Depreciation | ASSET | ContraAsset | CREDIT | No | Cumulative fixed asset depreciation |
| **2000** | Accounts Payable (A/P) | LIABILITY | AccountsPayable | CREDIT | **Yes** | Outstanding liabilities to vendors |
| **2050** | Employee Reimbursements Payable| LIABILITY | AccountsPayable | CREDIT | **Yes** | Approved unpaid employee claims |
| **2100** | Net Salaries Payable | LIABILITY | PayrollLiabilities | CREDIT | **Yes** | Net wages payable to staff |
| **2110** | Customer Advances Liability | LIABILITY | CustomerLiabilities | CREDIT | **Yes** | Unearned cash received before invoice issuance |
| **2150** | Customer Refund Payable | LIABILITY | CustomerLiabilities | CREDIT | **Yes** | Approved refunds pending bank disbursement |
| **2210** | Output CGST Payable | LIABILITY | TaxPayable | CREDIT | **Yes** | Central GST liability on intra-state sales |
| **2220** | Output SGST Payable | LIABILITY | TaxPayable | CREDIT | **Yes** | State GST liability on intra-state sales |
| **2230** | Output IGST Payable | LIABILITY | TaxPayable | CREDIT | **Yes** | Integrated GST liability on inter-state sales |
| **2250** | Employee TDS / Tax Withheld | LIABILITY | TaxPayable | CREDIT | Yes | Income tax deducted at source from salaries |
| **2300** | Deferred / Unearned Revenue | LIABILITY | DeferredRevenue | CREDIT | **Yes** | Billed revenue for services not yet delivered |
| **3000** | Share Capital / Owner's Capital| EQUITY | Equity | CREDIT | No | Contributed equity capital |
| **3100** | Retained Earnings | EQUITY | RetainedEarnings | CREDIT | **Yes** | Cumulative historical profits / losses |
| **3900** | Opening Balance Equity | EQUITY | Equity | CREDIT | **Yes** | Balancing account for verified cutover entries |
| **3999** | Unreconciled Opening Suspense | EQUITY | Suspense | CREDIT | **Yes** | Audit suspense account for unverified variances (controlled) |
| **4000** | General Service Revenue | REVENUE | OperatingRevenue | CREDIT | **Yes** | Earned revenue upon service satisfaction |
| **4100** | Consulting Income | REVENUE | OperatingRevenue | CREDIT | No | Professional advisory fees |
| **4900** | Trade Discounts Granted | REVENUE | ContraRevenue | DEBIT | Yes | Contractual price discounts |
| **4950** | Sales Returns & Allowances | REVENUE | ContraRevenue | DEBIT | **Yes** | Reductions from credit notes & refunds |
| **5000** | Cost of Goods Sold (COGS) | EXPENSE | CostOfGoodsSold | DEBIT | No | Direct delivery / production costs |
| **6010** | Salaries & Wages Expense | EXPENSE | PayrollExpense | DEBIT | **Yes** | Gross employee salary expense |
| **6100** | Travel & Conveyance | EXPENSE | OperatingExpense | DEBIT | No | Staff travel reimbursement expenses |
| **6200** | Office Supplies & Utilities | EXPENSE | OperatingExpense | DEBIT | No | Electricity, internet, office consumables |
| **6300** | Marketing & Advertising | EXPENSE | OperatingExpense | DEBIT | No | Lead generation and advertising |
| **6900** | Payment Gateway Fees | EXPENSE | OperatingExpense | DEBIT | **Yes** | Razorpay processing fees and gateway costs |

---

## 5. Part C – Revenue Recognition Architecture (Ind AS 115 / IFRS 15 / ASC 606)

Revenue recognition is fundamentally decoupled from invoice generation. Under modern accounting standards, revenue is recognized **when (or as) the entity satisfies a performance obligation by transferring control of promised goods or services to the customer**.

### 5.1 Six Independent Commercial Milestones
The architecture explicitly separates six distinct commercial events:

```mermaid
flowchart TD
    M1["1. Customer Advance Received<br>(Dr. Bank, Cr. Customer Advances 2110)"]
    M2["2. Advance Billing / Retainer Invoiced<br>(Dr. AR 1100, Cr. Deferred Revenue 2300, Cr. Output GST)"]
    M3["3. Standard Invoice Issued for Completed Work<br>(Dr. AR 1100, Cr. Earned Revenue 4000, Cr. Output GST)"]
    M4["4. Performance Obligation Progressively Satisfied<br>(Dr. Deferred Revenue 2300, Cr. Earned Revenue 4000)"]
    M5["5. Advance Applied Against Final Invoice<br>(Dr. Customer Advances 2110, Cr. AR 1100)"]
    M6["6. Cash Settlement Received<br>(Dr. Bank / Gateway 1020/1030, Cr. AR 1100)"]

    M1 --> M5
    M2 --> M4
    M3 --> M6
    M4 --> M6
    M5 --> M6
```

1. **Invoice Issuance**: The dispatch of a commercial invoice (`SENT`). Establishes a legal right to collect payment and establishes the statutory tax point of supply for GST. Does **not** determine whether revenue is earned.
2. **Performance Obligation Satisfaction**: The contractual delivery of goods or services (e.g. consulting hours logged, software access period elapsed, physical delivery accepted).
3. **Revenue Recognition**: The accounting act of crediting `4000 General Service Revenue` or `4100 Consulting Income`. Occurs either point-in-time or over-time as obligations are fulfilled.
4. **Advance Billing**: Invoicing prior to service delivery (e.g., annual SaaS subscriptions, quarterly retainers). Credits `2300 Deferred / Unearned Revenue` as a liability.
5. **Deferred Revenue (`2300`)**: A balance sheet liability representing customer billing for which performance obligations remain outstanding.
6. **Customer Advances (`2110`)**: An unbilled balance sheet liability representing cash received before an invoice has been issued.

### 5.2 Tenant-Configurable Revenue Recognition Policy
In `GeneralLedgerSetting`, each organization configures its default revenue policy:
* `RECOGNIZE_ON_INVOICE`: For simple service models where billing is strictly concurrent with completed delivery.
* `RECOGNIZE_ON_FULFILLMENT`: For advance billing and milestone contracts. Invoices credit `2300 Deferred Revenue`, and separate fulfillment events release revenue.
* `PROGRESSIVE_PERCENTAGE`: For long-term retainers or multi-month contracts where revenue amortizes ratably over time.

---

## 6. Part D – Indian GST Context for Advances (B-02)

### 6.1 Services vs. Goods Under Indian GST Law
* **Advances for Goods**: Under **Notification No. 66/2017-Central Tax (dated November 15, 2017)**, all registered persons paying tax under Section 9(1) of the CGST Act are **exempt from paying GST on advances received for the supply of goods**. GST is payable only at the time of issuing the tax invoice.
* **Advances for Services**: This exemption does **not** apply to services! Under **Section 13(2) of the CGST Act 2017**, the Time of Supply of services is the earlier of:
  1. The date of issue of invoice, or
  2. The date of receipt of payment.
  Therefore, when a customer pays an advance for a **service**, GST liability arises **immediately upon receipt of the advance**.

### 6.2 Advance Receipt Vouchers and Invoicing Adjustment
1. **Receipt Voucher**: Under **Section 31(3)(d) of the CGST Act**, upon receiving an advance payment with respect to a taxable service, the registered person must issue a **Receipt Voucher** showing the tax rate and tax amount.
2. **Refund Voucher**: If the service is subsequently not supplied and no tax invoice is issued, a **Refund Voucher** must be issued under Section 31(3)(e).
3. **Adjustment against Final Invoice**: When the final tax invoice is issued upon service completion, the advance payment and the tax already paid on the advance are adjusted against the total invoice amount.

### 6.3 Taxable Service Deposits vs. Refundable Security Deposits
* **Bona Fide Refundable Security Deposits**: Held as security for performance and not applied as consideration for supply. Under the proviso to Section 2(31) of the CGST Act, a deposit given in respect of the supply shall not be considered as payment unless the supplier applies such deposit as consideration for the supply. True security deposits do **not** attract GST.
* **Taxable Service Advances**: Payments received toward future service performance. These attract GST on receipt date.
* **Mandatory Professional Review**: Due to the statutory complexities of Indian GST, tenant configuration for advance tax points must be subject to professional tax counsel review prior to live production activation.

---

## 7. Part E – Non-Linear Refund State Machine & Event Accounting

The refund lifecycle is modeled as a non-linear state machine with explicit branching for successful settlements, gateway failures, and genuine subsequent reversals:

```mermaid
stateDiagram-v2
    [*] --> REQUESTED: User initiates refund request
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

### 7.1 State Definitions & Valid Transitions

| State | Definition | Valid Next States | Prohibited Transitions |
| :--- | :--- | :--- | :--- |
| **`REQUESTED`** | Draft refund created; undergoing operational verification | `AUTHORIZED`, `VOID` | Cannot transition directly to `SUBMITTED`, `PROCESSED`, `FAILED`, or `REVERSED`. |
| **`AUTHORIZED`** | Commercial approval granted; Credit Note issued if applicable | `SUBMITTED` | Cannot jump directly to `PROCESSED` without submission. |
| **`SUBMITTED`** | Transmitted to payment gateway API; in-flight in banking rails | `PROCESSED`, `FAILED` | Cannot transition to `REVERSED` (must be processed first) or `AUTHORIZED`. |
| **`PROCESSED`** | Payout confirmed by gateway webhook or settlement report | `REVERSED` | **Cannot transition to `FAILED`**. A completed payout cannot fail. |
| **`FAILED`** | Gateway rejected payout or bank account bounced | *None (Terminal)* | Cannot transition to `PROCESSED`. New attempt requires a distinct refund entity. |
| **`REVERSED`** | Genuine dispute recovery or chargeback clawback | *None (Terminal)* | Cannot be re-transitioned or modified. |
| **`VOID`** | Rejected during authorization; cancelled | *None (Terminal)* | Terminal cancellation. |

### 7.2 Decoupling Credit Note Accounting from Gateway Settlement

> [!IMPORTANT]
> **No Delay of Credit Note Accounting**: When a customer is granted a refund on a completed sale, a **Credit Note** is issued and recognized **immediately upon `AUTHORIZED`**. The business does not wait for banking rails to disburse funds before recording the sales deduction and tax credit.

1. **At `AUTHORIZED` (Credit Note Event)**:
   - Recognizes sales reduction, reduces Output GST, and establishes a refund payable liability:
     - `Dr. 4950 Sales Returns & Allowances` (Base deduction)
     - `Dr. 2210 Output CGST Payable` (Tax adjustment)
     - `Dr. 2220 Output SGST Payable` (Tax adjustment)
     - `Cr. 2150 Customer Refund Payable` (Gross liability owed to customer)
   - **Idempotency Key**: `CN-{organizationId}-{creditNoteId}`.
2. **At `SUBMITTED` (Operational Gateway Dispatch)**:
   - Gateway API call dispatched. Funds have not yet cleared.
   - **Zero Balance Sheet Entry**: Liability remains in `2150 Customer Refund Payable`.
3. **At `PROCESSED` (Cash Settlement Event)**:
   - Webhook confirms funds deducted from gateway settlement or bank account:
     - `Dr. 2150 Customer Refund Payable` (Gross liability cleared)
     - `Cr. 1030 Undeposited / Gateway Clearing` (or `1020 Operating Bank Account`)
   - **Idempotency Key**: `REF-PROC-{organizationId}-{refundId}`.
4. **At `FAILED` (Gateway Rejection Event)**:
   - Cash did not leave. The liability `2150 Customer Refund Payable` remains outstanding.
   - If customer opts for store credit instead:
     - `Dr. 2150 Customer Refund Payable`
     - `Cr. 2110 Customer Advances Liability`
5. **At `REVERSED` (Dispute / Chargeback Reversal Event)**:
   - Genuine post-settlement reversal (funds recovered by gateway back to merchant):
     - `Dr. 1030 Undeposited / Gateway Clearing`
     - `Cr. 2150 Customer Refund Payable` (or `4950 Sales Returns Recovery`)
   - Linked via `reversalOfId` to the settlement journal.
   - **Idempotency Key**: `REF-REV-{organizationId}-{refundId}`.

> [!WARNING]
> **Accounts Receivable Protection Invariant**: A refund on a fully settled invoice **never debits Accounts Receivable (`1100`)**. The customer does not owe money. Reductions are debited to `4950 Sales Returns & Allowances` (with Output GST reversal `2210/2220`) or `2110 Customer Advances Liability`.

---

## 8. Part F – Complete Database-Level Immutability Architecture

Relying on application-level checks is necessary but insufficient for financial statement integrity. Stage 9 establishes dual-layer immutability:

```mermaid
flowchart TD
    App["Application Layer (JournalPostingService)"] --> DB["PostgreSQL Database Engine"]
    
    subgraph EngineGuards ["PostgreSQL Trigger Protections"]
        Trig1["Trigger: enforce_posted_journal_immutability()"]
        Trig2["Trigger: enforce_journal_line_immutability()"]
    end
    
    DB --> Trig1
    DB --> Trig2
    
    Trig1 -- "Blocks UPDATE of all material fields<br>Blocks DELETE on POSTED/REVERSED" --> Block1["SQL Exception"]
    Trig2 -- "Blocks INSERT, UPDATE, DELETE<br>on lines of POSTED journals" --> Block2["SQL Exception"]
```

### 8.1 Material Fields Protected from Modification Once Posted
The PostgreSQL triggers protect **every material field** of a posted journal:
- `description`: Cannot be altered post-posting.
- `sourceType` and `sourceId`: Cannot be unlinked or redirected.
- `transactionDate` and `postingDate`: Cannot be backdated or moved.
- `organizationId`: Cannot be reassigned.
- `accountingPeriodId`: Cannot be transferred across periods.
- `totalDebit` and `totalCredit`: Financial totals permanently locked.
- `reversalOfId`: Association cannot be cleared or changed once set.
- `idempotencyKey`: Unique deduplication hash permanently locked.
- `createdById`, `approvedById`, `postedAt`: Audit actor trails permanently locked.
- `metadata`: Contextual payload permanently locked.
- `status`: Cannot transition to `DRAFT`, `SUBMITTED`, or `VOID`. Can only transition to `REVERSED`.

### 8.2 Privileged Administrative Overrides Protocol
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

## 9. Part G – Database-Enforced Actor Tenant Isolation & Maker-Checker

To guarantee that `createdById` and `approvedById` belong strictly to the same organization as the journal, the design utilizes **database-enforced relational constraints**:

### 9.1 Tenant Proof via `OrganizationMembership` Composite Foreign Keys
In the existing Prisma schema, `OrganizationMembership` defines `@@unique([organizationId, userId])`.
The proposed General Ledger schema establishes composite foreign keys linking directly to this constraint:

```prisma
model JournalEntry {
  // ...
  organizationId String
  createdById    String
  approvedById   String?

  // Composite foreign keys enforce tenant isolation at PostgreSQL engine level
  createdByMembership  OrganizationMembership  @relation("JournalCreatedByMembership", fields: [organizationId, createdById], references: [organizationId, userId], onDelete: Restrict)
  approvedByMembership OrganizationMembership? @relation("JournalApprovedByMembership", fields: [organizationId, approvedById], references: [organizationId, userId], onDelete: Restrict)
  // ...
}
```

At the PostgreSQL level, this generates:
```sql
ALTER TABLE "JournalEntry" 
ADD CONSTRAINT fk_journal_created_by_membership 
FOREIGN KEY (organization_id, created_by_id) 
REFERENCES "OrganizationMembership"(organization_id, user_id) 
ON DELETE RESTRICT;

ALTER TABLE "JournalEntry" 
ADD CONSTRAINT fk_journal_approved_by_membership 
FOREIGN KEY (organization_id, approved_by_id) 
REFERENCES "OrganizationMembership"(organization_id, user_id) 
ON DELETE RESTRICT;
```
This physically guarantees at the database engine level that neither `createdById` nor `approvedById` can reference a user who lacks active membership in `organizationId`.

### 9.2 Maker-Checker Dual-Authorization Enforcement
To guarantee segregation of duties:
1. **Database Check Constraint**:
   ```sql
   ALTER TABLE "JournalEntry"
   ADD CONSTRAINT chk_journal_maker_checker_segregation
   CHECK (approved_by_id IS NULL OR created_by_id <> approved_by_id);
   ```
   A creator **can never approve their own journal entry** at the SQL engine level.
2. **Tenant Policy Configuration**: In `GeneralLedgerSetting`:
   - `requireMakerChecker: Boolean` (default `false`)
   - `makerCheckerThreshold: Decimal?` (e.g. ₹ 100,000.00)
3. **Automated System Operational Postings**: System-generated entries triggered by verified operational transactions (e.g. payment captures, bank settlements) are posted automatically by the system service account without human maker-checker intervention.

---

## 10. Part H – Opening Balance Suspense Control (`3999`)

Account `3999 Unreconciled Opening Suspense` exists strictly as an emergency temporary audit isolation tool. It must **never** become an uncontrolled permanent plug or synthetic equity fabricator.

### 10.1 Governance & Operational Protocol
1. **Conditions for Use**: Permitted only when a verifiable bank balance, accounts receivable subledger, or statutory tax ledger has an irreconcilable timing difference during migration cutover.
2. **CFO Written Approval**: Posting any non-zero value to `3999` requires mandatory written sign-off by the Chief Financial Officer (CFO) or Finance Controller.
3. **Supporting Documentation**: A formal reconciliation schedule detailing the exact known variance must be attached to the cutover journal metadata.
4. **Strict Sunset Deadline (30–60 Days)**: Any balance in `3999` carries a mandatory statutory sunset clause of **30 calendar days** (maximum 60 calendar days under executive extension).
5. **Clearance Protocol**: As unrecorded historical transactions (e.g. unpresented cheques, unidentified bank receipts, unbilled client milestones) are identified, corrective journal entries must debit/credit `3999` until its balance is exactly **₹ 0.0000**.
6. **Cutover Blocking Rule**: Final sign-off and closure of the opening period **is strictly blocked** by the period manager if `3999` has a non-zero balance, unless an executive exception certificate is countersigned by the Board/Audit Committee.

---

## 11. Part I – Cutover Date Evaluation & Business Decision (B-06)

As of **November 30, 2026**, three candidate cutover dates have been evaluated. **No cutover date is finalized; all three are candidate dates subject to executive finance committee and CFO approval:**

| Evaluation Dimension | Candidate 1: December 1, 2026 (Immediate Next Day) | Candidate 2: January 1, 2027 (Calendar Year Start / Q3 Indian FY) | Candidate 3: April 1, 2027 (Beginning of Next Indian Fiscal Year) |
| :--- | :--- | :--- | :--- |
| **Preparation Window** | **< 24 Hours** (Severely constrained) | **31 Days** (1 full calendar month) | **121 Days** (4 full calendar months) |
| **Operational Feasibility** | Extreme operational rush; high risk of unreconciled opening suspense. | Clean 1-month window to reconcile subledgers; ideal for staging pilot. | Ample time to conduct complete financial audit and vendor balance confirmations. |
| **Fiscal Year Context** | Mid-year cutover; splits Indian fiscal year (Apr–Nov historical, Dec–Mar live GL). | Calendar year start; falls in **Q3 of an April–March Indian financial year**. | **Zero mid-year P&L split**. Clean start for Indian FY 2027-2028. |
| **Statutory GST Alignment**| Requires mid-period reconciliation with GSTR-3B filings. | Aligns with start of Q4 operational quarter. | **Perfect statutory alignment** with annual GSTR-9 and corporate balance sheet close. |
| **Candidate Status** | **NOT RECOMMENDED** due to extreme migration risk. | **CANDIDATE FOR STAGING / PILOT** (Subject to business approval). | **CANDIDATE FOR STATUTORY PRODUCTION** (Subject to business approval and completed reconciliation). |

---

## 12. Part J – Phased Implementation Roadmap & Readiness Verdict

* **Stage 9A**: Architecture & Blueprint (**CURRENT PHASE - COMPLETE**).
* **Stage 9B**: Database Schema Foundation, Composite Multi-Tenancy & Period Manager.
* **Stage 9C**: Centralized Journal Posting Engine & Invariant Verification.
* **Stage 9D**: Operational Event Adapters (Invoices, Payments, Refunds, Claims).
* **Stage 9E**: Financial Reporting Engine (Trial Balance, P&L, Balance Sheet).
* **Stage 9F**: Future Subsystems (Vendor Bills, Accounts Payable, Payroll).

$$\mathbf{STATUS: \quad READY \quad FOR \quad STAGE \quad 9B \quad UPON \quad EXPLICIT \quad USER \quad APPROVAL}$$
