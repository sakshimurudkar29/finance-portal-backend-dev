# STAGE 9A: IMPLEMENTATION ROADMAP, MIGRATION STRATEGY & TEST PLAN (FINAL SPECIFICATION)

**Document Version**: 2.2.0  
**Status**: ARCHITECTURAL PLANNING SPECIFICATION (READ-ONLY)  
**Authors**: Senior Backend Architect, Quality Assurance Engineer, Financial Audit Specialist  
**Last Revised**: November 30, 2026  

---

## 1. Revision History & Audit Corrections

| Version | Date | Original Design Issue / Audit Gap | Correction Made | Reason / Quality Standard | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1.0.0** | Nov 30, 2026 | Initial Draft | Baseline cutover strategy | Initial draft | Superseded |
| **2.0.0** | Nov 30, 2026 | **Defect 4**: Incomplete opening balance protocol (only bank, AR, unpaid claims)<br>**Defect 10**: Vague multi-currency policy<br>**Defect 11**: Single permission for ledger | Designed 12-point Balance Sheet opening protocol; defined INR base currency; introduced 8 granular permissions | Auditing standards, segregation of duties, zero-sum trial balance | Superseded |
| **2.1.0** | Nov 30, 2026 | **Audit Refinement 4**: Risk of `3999 Suspense` becoming permanent equity plug<br>**Audit Refinement 6**: Cutover date options evaluated against Nov 30, 2026<br>**Audit Refinement 5**: Test matrix missing trigger INSERT tests & refund stages | • Mandated CFO written sign-off, 30–60 day sunset clause, and cutover blocking on `3999 Suspense`.<br>• Evaluated candidate cutover timelines.<br>• Expanded test matrix to 28 comprehensive scenarios including DB triggers and refund lifecycle stages. | Statutory Audit Impartiality, Cutover Governance, Quality Assurance | Superseded |
| **2.2.0** | Nov 30, 2026 | **Technical Consistency 4**: Terminology error calling Jan 1 "India Q4"; premature finalization of cutover date.<br>**Technical Consistency 2 & 3**: Missing test cases for all material field immutability and actor membership composite FKs. | • Corrected fiscal terminology (Jan 1 is Q3 of Indian fiscal year).<br>• Explicitly retained all dates as candidates pending business approval; zero premature finalization.<br>• Expanded QA matrix to 30 scenarios validating all material fields and actor membership constraints. | Accounting Calendar Accuracy, Board Governance, Complete Verification Matrix | **FINAL APPROVED SPECIFICATION** |

---

## 2. Cutover Date Evaluation & Business Decision (B-06)

As of **November 30, 2026**, three candidate cutover dates have been evaluated. **No cutover date is finalized; all three are candidate dates subject to executive finance committee and CFO approval:**

```mermaid
timeline
    title Candidate Cutover Timelines
    Nov 30, 2026 : Current Baseline (Stages 1-8 Complete, 324 Tests Pass)
    Dec 01, 2026 : Candidate 1 (Immediate Next Day) : High operational rush : Insufficient reconciliation window
    Jan 01, 2027 : Candidate 2 (Calendar Year Start / Q3 Indian FY) : 31-day preparation window : Suitable for staging pilot
    Apr 01, 2027 : Candidate 3 (Next Indian FY Start - Apr 1) : 121-day preparation window : Zero mid-year P&L split
```

### 2.1 Comparative Analysis Matrix

| Evaluation Dimension | Candidate 1: December 1, 2026 (Immediate Next Day) | Candidate 2: January 1, 2027 (Calendar Year Start / Q3 Indian FY) | Candidate 3: April 1, 2027 (Beginning of Next Indian Fiscal Year) |
| :--- | :--- | :--- | :--- |
| **Lead Time Available** | **< 24 Hours** | **31 Days** (1 full calendar month) | **121 Days** (4 full calendar months) |
| **Migration Risk** | **EXTREME**. Reconciling subledgers and bank statements overnight creates severe error risk. | **LOW TO MODERATE**. Provides 4 weeks to perform pre-cutover trial runs in staging. | **MINIMAL**. Complete operational alignment with annual statutory audit and filings. |
| **Fiscal Year Context** | Mid-year cutover; splits Indian fiscal year (Apr–Nov historical, Dec–Mar live GL). | Calendar-year start; falls in **Q3 of an April–March Indian financial year**. | **Zero mid-year P&L split**. Clean start for Indian FY 2027-2028. |
| **Bank Reconciliation** | Rushed reconciliation of November 30 bank statement without clearance verification. | Complete reconciliation of November and December bank statements. | Full audited bank reconciliation as of March 31 midnight. |
| **Statutory Tax Alignment**| Requires mid-period reconciliation with GSTR-3B filings. | Aligns with start of Q4 operational quarter. | **Perfect statutory alignment** with annual GSTR-9 and corporate balance sheet close. |
| **Candidate Status** | **NOT RECOMMENDED** due to extreme migration risk. | **CANDIDATE FOR STAGING / PILOT** (Subject to business approval). | **CANDIDATE FOR STATUTORY PRODUCTION** (Subject to business approval and completed reconciliation). |

---

## 3. Data Migration & Opening Balance Strategy

### 3.1 The Non-Negotiable Cutover Principle: Zero Synthetic Fabrication
* **Regulatory Invariant**: The system must **never fabricate historical accounting entries, GST values, or ledger balances**.
* **Why Full Historical Backfill is Prohibited**:
  - Invoices created before Stage 3B lack verified line-item tax rates and discount decimal breakdowns.
  - Attempting to synthesize debit/credit lines for historical transactions without supporting tax filings would distort historical financial statements and create legal audit vulnerabilities.
* **The Mandated Cutover Protocol**:
  1. A formal Cutover Date is agreed upon with the executive finance committee.
  2. Operating transactions prior to the cutover date remain in transactional tables for historical search and reporting.
  3. A single, comprehensive, verified **Opening Balance Journal (`JE-OPENING`)** is posted on the cutover date.
  4. From the cutover date forward, 100% of commercial transactions post live double-entry journal entries.

---

### 3.2 Opening Balance Protocol Across All Balance Sheet Categories

Every balance sheet account must have an authoritative, verified source of truth:

```mermaid
flowchart TD
    subgraph Assets ["1. Asset Verification"]
        A_Bank["1020 Bank: Reconciled Bank Statement"]
        A_AR["1100 AR: Subledger Sum of Open Invoice.balanceDue"]
        A_ITC["13xx GST ITC: GSTR-2B Electronic Credit Ledger"]
        A_FA["1500 Fixed Assets: Capital Asset Register"]
    end

    subgraph Liabilities ["2. Liability Verification"]
        L_AP["2000 AP / 2050 Claims: Approved Unreimbursed Expenses"]
        L_GST["22xx GST Output: GSTR-3B Tax Liability Ledger"]
        L_Adv["2110 Customer Advances: Unapplied Customer Deposits"]
        L_Def["2300 Deferred Revenue: Unearned Service Retainers"]
    end

    subgraph Equity ["3. Equity & Balancing"]
        E_Cap["3000 Share Capital: Corporate Statutory Register"]
        E_Ret["3100 Retained Earnings: Audited Prior Year Financials"]
        E_Bal["3900 Opening Balance Equity: Net Balancing Account"]
        E_Susp["3999 Unreconciled Suspense: Unverified Variance (Controlled)"]
    end

    Assets --> Journal["Opening Balance Journal (JE-2026-OPENING)"]
    Liabilities --> Journal
    Equity --> Journal
```

#### Detailed Sources of Truth

| Account Code | Account Name | Account Type | Authoritative Source of Truth | Required Supporting Evidence |
| :--- | :--- | :--- | :--- | :--- |
| **1010** | Cash on Hand | ASSET | Physical cash count report as of cutover midnight | Signed physical cash count certificate |
| **1020** | Operating Bank Account | ASSET | Official bank statement as of cutover midnight | Bank statement & bank reconciliation statement |
| **1030** | Undeposited / Gateway Clearing | ASSET | Razorpay merchant dashboard unsettled balance | Gateway settlement report |
| **1100** | Accounts Receivable (A/R) | ASSET | Sum of open `Invoice.balanceDue` where status is `SENT`/`PARTIALLY_PAID`/`OVERDUE` | Detailed aged debtor subledger report |
| **1310/20/30**| Input GST Receivable (ITC) | ASSET | GST Portal GSTR-2B Electronic Credit Ledger balance | Official GST portal ledger export |
| **1500** | Office Equipment & Computers | ASSET | Audited fixed asset register | Fixed asset register & invoice copies |
| **1590** | Accumulated Depreciation | ASSET (Contra)| Depreciation schedules up to cutover date | Fixed asset register depreciation schedule |
| **2000** | Accounts Payable (A/P) | LIABILITY | Verified supplier statements (if AP tracked) | Supplier balance confirmation letters |
| **2050** | Employee Reimbursements | LIABILITY | Sum of `FinanceExpense.amount` where status is `APPROVED` | Approved expense claim export |
| **2110** | Customer Advances Liability | LIABILITY | Unallocated customer bank receipts awaiting invoice | Customer advance receipt ledger |
| **2150** | Customer Refund Payable | LIABILITY | Approved refunds pending bank disbursement | Approved refund claim register |
| **2210/20/30**| Output GST Payable | LIABILITY | GSTR-3B return liability awaiting tax challan payout | GSTR-3B return draft / tax ledger |
| **2300** | Deferred / Unearned Revenue | LIABILITY | Billed contracts where performance obligation is incomplete | Service delivery schedule & contract terms |
| **3000** | Share Capital | EQUITY | Company registrar (MCA) filings / capital register | Share certificates & statutory filings |
| **3100** | Retained Earnings | EQUITY | Prior year audited Balance Sheet closing balance | Signed audited balance sheet |
| **3900** | Opening Balance Equity | EQUITY | Net residual equity to balance opening trial balance | Fully calculated zero-sum reconciliation |
| **3999** | Unreconciled Opening Suspense| EQUITY | **Emergency unverified variance only** (Target = ₹ 0.00) | Mandatory CFO sign-off & investigation memo |

---

### 3.3 Strict Governance Protocol on `3999 Unreconciled Opening Suspense`

1. **Strictly Temporary**: Account `3999` is an audit isolation tool, never a permanent balancing plug.
2. **Mandatory CFO Sign-Off**: Posting any opening balance journal containing a non-zero value in `3999` requires explicit written authorization from the CFO or Finance Controller.
3. **Investigation Memo**: A formal reconciliation memorandum documenting the exact source of discrepancy must be attached to the journal metadata.
4. **Sunset Clause (30 to 60 Days)**: All entries in `3999` must be resolved and cleared to ₹ 0.00 within **30 calendar days** (maximum 60 calendar days with Audit Committee approval).
5. **Mandatory Clearance Protocol**: As unpresented cheques, unidentified bank receipts, or unrecorded vendor bills are identified, corrective reclassification entries are posted against `3999`.
6. **Period Close Blocking Rule**: The accounting period manager **strictly blocks closing the opening period** if `3999` has an unresolved non-zero balance, unless an executive exception certificate is issued.

---

## 4. Comprehensive Quality Assurance Test Matrix (30 Test Cases)

| Test ID | Test Category | Specific Assertion & Verification | Expected Outcome |
| :--- | :--- | :--- | :--- |
| **TC-01** | **GL Invariant** | Post journal with Debits $\neq$ Credits | Throws `400 UnbalancedJournalError` |
| **TC-02** | **GL Invariant** | Post journal with 1 line | Throws `400 MinimumLinesRequired` |
| **TC-03** | **GL Invariant** | Post line with both debit $>0$ and credit $>0$ | Throws `400 InvalidLinePolarityError` |
| **TC-04** | **GL Invariant** | Post line with negative debit or credit | Throws `400 NegativeAmountNotAllowed` |
| **TC-05** | **Immutability** | Attempt SQL `UPDATE` on `JournalEntry` totals/dates/status | PostgreSQL trigger raises exception |
| **TC-06** | **Immutability** | Attempt SQL `UPDATE` on `description`, `sourceId`, `metadata` | PostgreSQL trigger raises exception |
| **TC-07** | **Immutability** | Attempt SQL `DELETE` on posted or reversed `JournalEntry` | PostgreSQL trigger raises exception |
| **TC-08** | **Immutability** | Execute SQL `INSERT` on `JournalLine` pointing to posted journal | PostgreSQL trigger raises exception |
| **TC-09** | **Immutability** | Execute SQL `UPDATE` or `DELETE` on `JournalLine` of posted entry | PostgreSQL trigger raises exception |
| **TC-10** | **Immutability** | Attempt to modify `reversalOfId` or revert status to `DRAFT` | PostgreSQL trigger raises exception |
| **TC-11** | **Period Control**| Post journal into a `CLOSED` or `LOCKED` accounting period | Throws `400 ClosedPeriodPostingError` |
| **TC-12** | **Period Control**| Period close when `3999 Suspense` has non-zero balance | Rejects close unless CFO exception signed |
| **TC-13** | **Multi-Tenancy** | Line references `accountId` belonging to another organization | PostgreSQL composite FK blocks insert |
| **TC-14** | **Actor Isolation**| `createdById` references user not in `JournalEntry.organizationId` | Composite FK to `OrganizationMembership` blocks insert |
| **TC-15** | **Actor Isolation**| `approvedById` references user not in `JournalEntry.organizationId` | Composite FK to `OrganizationMembership` blocks insert |
| **TC-16** | **Governance** | Maker attempts to approve own journal (`createdById === approvedById`)| SQL check constraint `chk_journal_maker_checker` blocks update |
| **TC-17** | **Governance** | Manual journal above configured threshold without approval | Status remains `SUBMITTED`, not in GL |
| **TC-18** | **Governance** | System operational postings (payments, invoices) execute auto | Postings succeed without manual checker |
| **TC-19** | **Idempotency** | Duplicate source event with same `idempotencyKey` | Returns existing entry; zero duplicate lines |
| **TC-20** | **Concurrency** | 20 parallel threads request sequential journal numbers | All 20 numbers sequential; 0 collisions |
| **TC-21** | **Commercial AR** | Post standard Invoice: Dr. AR / Cr. Revenue / Cr. GST | Correct dual-sided lines generated |
| **TC-22** | **Commercial AR** | Advance Invoice: Dr. AR / Cr. Deferred Revenue / Cr. GST | Balance sheet liability recognized |
| **TC-23** | **Commercial AR** | Progressive Delivery: Dr. Deferred Revenue / Cr. Revenue | Revenue amortized correctly |
| **TC-24** | **Payment** | Gateway Payment: Dr. Gateway Clearing / Cr. AR | Gross clearing debited, AR credited |
| **TC-25** | **Payment** | Bank Settlement: Dr. Bank / Dr. Fees / Cr. Gateway Clearing | Net deposited, clearing cleared |
| **TC-26** | **Refund State**| Refund transitions `REQUESTED -> AUTHORIZED` | Posts Credit Note: Dr. Sales Returns / Cr. Refund Payable |
| **TC-27** | **Refund State**| Refund transitions `SUBMITTED -> PROCESSED` | Posts Settlement: Dr. Refund Payable / Cr. Bank |
| **TC-28** | **Refund State**| Refund transitions `SUBMITTED -> FAILED` | Zero cash moved; Refund Payable retained |
| **TC-29** | **Refund State**| Attempt invalid transition `PROCESSED -> FAILED` | State machine validation throws `400 InvalidStateTransition` |
| **TC-30** | **Regression** | Execute all 15 existing test suites (Stages 1–8) | **324 / 324 tests pass (100%)** |

---

## 5. Phased Implementation Roadmap

```mermaid
timeline
    title Stage 9 Engineering Roadmap
    Stage 9A : Architecture & Blueprint (Current) : Non-linear refund state machine : Complete immutability triggers
    Stage 9B : Schema & COA Foundation : Composite multi-tenant schema : Period manager & accounts
    Stage 9C : Centralized Posting Engine : 15 Accounting invariants : Immutability triggers & reversals
    Stage 9D : Transactional Event Adapters : Invoices & payments auto-post : Claims & refund integration
    Stage 9E : Financial Reporting Engine : Trial Balance & Balance Sheet : P&L & Account Ledger
    Stage 9F : Future Subsystems & Audit : Accounts Payable & Vendor Bills : Final ERP certification
```

### Sub-Stage Execution Deliverables
1. **Stage 9A**: Architecture & Accounting Blueprint (**CURRENT - COMPLETE**).
2. **Stage 9B**: Schema Foundation, Composite Multi-Tenancy & Period Manager (`prisma/schema.prisma` updates, DB migration, COA seeding, Period APIs).
3. **Stage 9C**: Centralized Journal Posting Engine (`JournalPostingService`, 15 invariants, PostgreSQL triggers, sequence generator, reversal service).
4. **Stage 9D**: Operational Event Adapters (Wire Invoice, Payment, Refund, Expense coordinators to auto-post journals).
5. **Stage 9E**: Financial Reporting Engine (Trial Balance, Balance Sheet, P&L, Account Statement, Indirect Cash Flow).
6. **Stage 9F**: Future Subsystems (Accounts Payable, Vendor Bills, Corporate Payroll).
