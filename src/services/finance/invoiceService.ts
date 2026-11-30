import { prisma } from "../../lib/prisma";
import { InvoiceStatus, Prisma } from "@prisma/client";
import {
  toDecimal,
  toMoney,
  toRate,
  roundMoney,
  addMoney,
  subMoney,
  mulMoney,
  divMoney,
  sumMoney,
  percentMoney,
  serializeMoney,
  isZero,
  isPositive,
  isEqual,
  isGreaterThan,
  isGreaterThanOrEqual,
  isLessThan,
  MoneyInput,
} from "../../shared/utils/money";

export interface InvoiceItemInput {
  description?: string;
  quantity: number;
  price: MoneyInput;
  taxRate?: MoneyInput | null;
  discount?: MoneyInput | null;
}

export type DiscountType = "PERCENTAGE" | "FIXED";

export interface InvoiceCalculationOptions {
  items: InvoiceItemInput[];
  taxRate?: MoneyInput | null; // Explicit overall tax rate percentage (optional, no silent 18% fallback)
  discountType?: DiscountType | null;
  discountValue?: MoneyInput | null; // Percentage (e.g. 10 for 10%) or Fixed Amount (e.g. 500)
  allowInvalidQuantity?: boolean; // For audit / historical reconciliation without throwing
  historicalTotalAmount?: MoneyInput | null; // Historical stored total to preserve & reconcile against
}

export interface DetailedLineItem {
  description?: string;
  quantity: number;
  unitPrice: Prisma.Decimal;
  baseAmount: Prisma.Decimal;
  discountPercentage: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  allocatedInvoiceDiscount?: Prisma.Decimal;
  netAmount: Prisma.Decimal;
  taxRate: Prisma.Decimal | null;
  taxAmount: Prisma.Decimal | null;
  totalAmount: Prisma.Decimal | null;
}

export interface InvoiceTotalsResult {
  // Pure Decimal values for persistence / internal logic
  subtotalDecimal: Prisma.Decimal;
  discountAmountDecimal: Prisma.Decimal;
  netAmountDecimal: Prisma.Decimal;
  taxRateDecimal: Prisma.Decimal | null;
  taxAmountDecimal: Prisma.Decimal | null;
  grandTotalDecimal: Prisma.Decimal | null;
  candidateTotalDecimal: Prisma.Decimal | null;
  taxStatus: "UNVERIFIED" | "VERIFIED" | "EXEMPT";
  reconciliationStatus: "RECONCILED" | "PENDING_AUDIT" | "DISCREPANCY" | "MULTIPLE_AUDIT_ISSUES";
  reconciliationNotes: string | null;
  isTaxFullyVerified: boolean;
  hasInvalidQuantity: boolean;
  lineItems: DetailedLineItem[];

  // Serialized numbers for 100% backward-compatible frontend responses & PDF generation
  subtotal: number;
  discountAmount: number;
  taxRate: number | null;
  tax: number | null; // Aliased for existing code calling totals.tax
  taxAmount: number | null;
  grandTotal: number | null;
  candidateTotal: number | null;
  totalAmount: number | null; // Aliased for standard naming
}

export interface PaymentRecordInput {
  amount: MoneyInput;
  status: string;
}

export interface BalanceResult {
  totalAmountDecimal: Prisma.Decimal | null;
  amountPaidDecimal: Prisma.Decimal;
  authorizedAmountDecimal: Prisma.Decimal;
  refundedAmountDecimal: Prisma.Decimal;
  balanceDueDecimal: Prisma.Decimal | null;
  isFullyPaid: boolean;
  isPartiallyPaid: boolean;

  // Serialized numbers for API compatibility
  totalAmount: number | null;
  amountPaid: number;
  authorizedAmount: number;
  refundedAmount: number;
  balanceDue: number | null;
}

/**
 * Calculates comprehensive invoice totals using Stage 2 decimal arithmetic.
 * Resolves all 4 Stage 3B blockers:
 * - Blocker 1: Unknown tax rates -> no 18% fallback when taxRate is null/undefined. Missing tax is UNVERIFIED. Authoritative tax/total withheld.
 * - Blocker 2: Invoice-level percentage and fixed discounts properly allocated across line items without double-counting.
 * - Blocker 3: Total discounts never exceed eligible invoice amount (capped at subtotal/eligible net).
 * - Blocker 4: Invalid quantities excluded from totals, flagged for audit, not confused with missing tax information.
 */
export function calculateInvoiceTotals(
  invoice: InvoiceCalculationOptions
): InvoiceTotalsResult {
  let hasInvalidQuantity = false;
  let hasInvalidTaxRate = false;

  let explicitInvoiceTaxRate: Prisma.Decimal | null = null;
  if (invoice.taxRate !== undefined && invoice.taxRate !== null) {
    const rawInvRate = toRate(invoice.taxRate);
    if (rawInvRate.isNegative() || isGreaterThan(rawInvRate, 100)) {
      if (!invoice.allowInvalidQuantity) {
        throw new Error("[INVOICE ERROR] Invalid tax rate: tax rate cannot be negative or exceed 100%.");
      }
      explicitInvoiceTaxRate = null;
      hasInvalidTaxRate = true;
    } else {
      explicitInvoiceTaxRate = rawInvRate;
    }
  }

  // 1. Initial pass: Calculate line-level base, line discounts, and pre-invoice-discount net
  const preProcessedLines = (invoice.items || []).map((item, idx) => {
    if (item.quantity < 0 && !invoice.allowInvalidQuantity) {
      throw new Error("[INVOICE ERROR] Item quantity cannot be negative.");
    }

    const priceRate = toRate(item.price);
    if (priceRate.isNegative() && !invoice.allowInvalidQuantity) {
      throw new Error("[INVOICE ERROR] Item price cannot be negative.");
    }

    const isQtyValid = item.quantity > 0 && !priceRate.isNegative();
    if (item.quantity <= 0 || priceRate.isNegative()) {
      hasInvalidQuantity = true;
    }

    const decQty = isQtyValid ? new Prisma.Decimal(item.quantity) : new Prisma.Decimal(0);
    const decPrice = priceRate;
    const lineBase = isQtyValid
      ? decQty.mul(decPrice).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : new Prisma.Decimal(0);

    let rawDiscountPct = item.discount !== undefined && item.discount !== null
      ? toRate(item.discount)
      : new Prisma.Decimal(0);
    if (rawDiscountPct.isNegative()) {
      rawDiscountPct = new Prisma.Decimal(0);
    } else if (isGreaterThan(rawDiscountPct, 100)) {
      rawDiscountPct = new Prisma.Decimal(100);
    }
    const lineDiscountPct = rawDiscountPct;
    const lineDiscountAmt = isQtyValid ? percentMoney(lineBase, lineDiscountPct) : new Prisma.Decimal(0);
    const lineNetBeforeInvoiceDisc = lineBase.sub(lineDiscountAmt);

    // Blocker 1 & 5: Validate taxRate (negative, excessive, or unknown)
    // Do not silently convert invalid rates into zero-tax exemptions.
    let lineTaxRate: Prisma.Decimal | null = null;
    if (item.taxRate !== undefined && item.taxRate !== null) {
      const rawRate = toRate(item.taxRate);
      if (rawRate.isNegative() || isGreaterThan(rawRate, 100)) {
        if (!invoice.allowInvalidQuantity) {
          throw new Error("[INVOICE ERROR] Invalid tax rate: tax rate cannot be negative or exceed 100%.");
        }
        lineTaxRate = null; // UNVERIFIED (never convert to 0%!)
        hasInvalidTaxRate = true;
      } else {
        lineTaxRate = rawRate;
      }
    } else if (item.taxRate === undefined && explicitInvoiceTaxRate !== null) {
      lineTaxRate = explicitInvoiceTaxRate;
    } else {
      lineTaxRate = null; // UNVERIFIED
    }

    return {
      description: item.description,
      quantity: item.quantity,
      isQtyValid,
      unitPrice: decPrice,
      baseAmount: lineBase,
      discountPercentage: lineDiscountPct,
      lineDiscountAmount: lineDiscountAmt,
      netBeforeInvoiceDisc: lineNetBeforeInvoiceDisc,
      taxRate: lineTaxRate,
    };
  });

  const subtotalDecimal = preProcessedLines
    .reduce((acc, it) => acc.add(it.baseAmount), new Prisma.Decimal(0))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const totalLineDiscountDecimal = preProcessedLines
    .reduce((acc, it) => acc.add(it.lineDiscountAmount), new Prisma.Decimal(0))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const totalNetBeforeInvoiceDisc = preProcessedLines
    .reduce((acc, it) => acc.add(it.netBeforeInvoiceDisc), new Prisma.Decimal(0))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  // Blocker 3: Calculate invoice-level discount order & basis
  // Line discounts are applied first. Percentage invoice discount is calculated against the
  // remaining eligible merchandise net basis (totalNetBeforeInvoiceDisc), strictly capped so that
  // total discounts NEVER exceed the eligible invoice amount (subtotalDecimal)!
  let rawInvoiceDiscountAmt = new Prisma.Decimal(0);
  if (invoice.discountType && invoice.discountValue !== undefined && invoice.discountValue !== null) {
    const rawVal = toRate(invoice.discountValue);
    if (!rawVal.isNegative()) {
      if (invoice.discountType === "PERCENTAGE") {
        const pct = isGreaterThan(rawVal, 100) ? new Prisma.Decimal(100) : rawVal;
        rawInvoiceDiscountAmt = percentMoney(totalNetBeforeInvoiceDisc, pct);
      } else if (invoice.discountType === "FIXED") {
        rawInvoiceDiscountAmt = toMoney(invoice.discountValue);
      }
    }
  }

  // Blocker 3: Ensure total discounts never exceed the eligible invoice amount (subtotalDecimal).
  // Capped invoice discount cannot exceed totalNetBeforeInvoiceDisc.
  const maxAllowableInvoiceDiscount = isGreaterThan(totalNetBeforeInvoiceDisc, 0)
    ? totalNetBeforeInvoiceDisc
    : new Prisma.Decimal(0);
  const cappedInvoiceDiscountAmt = isGreaterThan(rawInvoiceDiscountAmt, maxAllowableInvoiceDiscount)
    ? maxAllowableInvoiceDiscount
    : rawInvoiceDiscountAmt;

  const totalDiscountDecimal = totalLineDiscountDecimal
    .add(cappedInvoiceDiscountAmt)
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  const positiveNet = isGreaterThan(subtotalDecimal.sub(totalDiscountDecimal), 0)
    ? subtotalDecimal.sub(totalDiscountDecimal)
    : new Prisma.Decimal(0);

  // Blocker 2: Prorate invoice-level discount across lines in proportion to netBeforeInvoiceDisc
  const eligibleLines = preProcessedLines.filter((l) => l.isQtyValid && isGreaterThan(l.netBeforeInvoiceDisc, 0));
  let allocatedInvoiceDiscountSoFar = new Prisma.Decimal(0);
  let eligibleSeen = 0;

  // Blocker 1 & 4: Check tax completeness across VALID items ONLY!
  // Invalid-quantity items must not be classified as missing tax info.
  const validLines = preProcessedLines.filter((l) => l.isQtyValid);
  const allValidItemsHaveTax = (validLines.length === 0 || validLines.every((l) => l.taxRate !== null)) && !hasInvalidTaxRate;

  const processedLineItems: DetailedLineItem[] = preProcessedLines.map((line) => {
    let lineAllocatedInvoiceDiscount = new Prisma.Decimal(0);
    if (line.isQtyValid && isGreaterThan(totalNetBeforeInvoiceDisc, 0) && isGreaterThan(line.netBeforeInvoiceDisc, 0)) {
      eligibleSeen++;
      if (eligibleSeen === eligibleLines.length) {
        const remainingDiscount = cappedInvoiceDiscountAmt.sub(allocatedInvoiceDiscountSoFar);
        lineAllocatedInvoiceDiscount = isLessThan(remainingDiscount, 0)
          ? new Prisma.Decimal(0)
          : (isGreaterThan(remainingDiscount, line.netBeforeInvoiceDisc)
              ? line.netBeforeInvoiceDisc
              : remainingDiscount);
      } else {
        const ratio = line.netBeforeInvoiceDisc.div(totalNetBeforeInvoiceDisc);
        const rawAllocated = cappedInvoiceDiscountAmt.mul(ratio).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
        lineAllocatedInvoiceDiscount = isGreaterThan(rawAllocated, line.netBeforeInvoiceDisc)
          ? line.netBeforeInvoiceDisc
          : rawAllocated;
        allocatedInvoiceDiscountSoFar = allocatedInvoiceDiscountSoFar.add(lineAllocatedInvoiceDiscount);
      }
    }

    const effectiveLineNet = isLessThan(line.netBeforeInvoiceDisc.sub(lineAllocatedInvoiceDiscount), 0)
      ? new Prisma.Decimal(0)
      : line.netBeforeInvoiceDisc.sub(lineAllocatedInvoiceDiscount);
    const totalLineDiscountAmt = line.lineDiscountAmount.add(lineAllocatedInvoiceDiscount);

    let lineTaxAmt: Prisma.Decimal | null = null;
    let lineTotal: Prisma.Decimal | null = null;

    if (line.isQtyValid && line.taxRate !== null) {
      lineTaxAmt = percentMoney(effectiveLineNet, line.taxRate);
      lineTotal = effectiveLineNet.add(lineTaxAmt);
    }

    return {
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      baseAmount: line.baseAmount,
      discountPercentage: line.discountPercentage,
      discountAmount: totalLineDiscountAmt,
      allocatedInvoiceDiscount: lineAllocatedInvoiceDiscount,
      netAmount: effectiveLineNet,
      taxRate: line.taxRate,
      taxAmount: lineTaxAmt,
      totalAmount: lineTotal,
    };
  });

  // Determine Tax Status & Authoritative Totals
  let taxStatus: "UNVERIFIED" | "VERIFIED" | "EXEMPT" = "UNVERIFIED";
  let taxAmountDecimal: Prisma.Decimal | null = null;
  let grandTotalDecimal: Prisma.Decimal | null = null;
  let isTaxFullyVerified = false;

  if (hasInvalidQuantity) {
    taxStatus = "UNVERIFIED";
    taxAmountDecimal = null; // Withheld!
    grandTotalDecimal = null; // Withheld!
    isTaxFullyVerified = false;
  } else if (preProcessedLines.length === 0) {
    // Empty invoice (zero items): lacks supply specifications.
    // Must NOT be classified as EXEMPT without an explicit valid business rule.
    // Classified under pending-audit with unverified tax status and withheld totals.
    taxStatus = "UNVERIFIED";
    taxAmountDecimal = null;
    grandTotalDecimal = null;
    isTaxFullyVerified = false;
  } else if (isZero(subtotalDecimal)) {
    // Zero-value invoice: subtotal is 0.00
    // If tax rate is missing on any item, tax cannot be verified.
    if (!allValidItemsHaveTax) {
      taxStatus = "UNVERIFIED";
      taxAmountDecimal = null;
      grandTotalDecimal = null;
      isTaxFullyVerified = false;
    } else {
      taxAmountDecimal = new Prisma.Decimal(0);
      grandTotalDecimal = new Prisma.Decimal(0);
      isTaxFullyVerified = true;
      const hasTaxableItem = validLines.some((l) => l.taxRate !== null && isGreaterThan(l.taxRate, 0));
      taxStatus = hasTaxableItem ? "VERIFIED" : "EXEMPT";
    }
  } else if (!allValidItemsHaveTax) {
    taxStatus = "UNVERIFIED";
    taxAmountDecimal = null; // Withheld!
    grandTotalDecimal = null; // Withheld!
    isTaxFullyVerified = false;
  } else {
    // All valid items have verified taxRate and subtotal > 0
    taxAmountDecimal = processedLineItems
      .reduce((acc, it) => acc.add(it.taxAmount!), new Prisma.Decimal(0))
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    grandTotalDecimal = processedLineItems
      .reduce((acc, it) => acc.add(it.totalAmount!), new Prisma.Decimal(0))
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    isTaxFullyVerified = true;
    const hasTaxableItem = validLines.some((l) => isGreaterThan(l.taxRate!, 0));
    taxStatus = hasTaxableItem ? "VERIFIED" : "EXEMPT";
  }

  // Blocker 1: Candidate total stores newly calculated line items sum
  const candidateTotalDecimal = grandTotalDecimal;

  // Authoritative total & reconciliation status derivation:
  let finalTotalAmountDecimal: Prisma.Decimal | null = null;
  let reconciliationStatus: "RECONCILED" | "PENDING_AUDIT" | "DISCREPANCY" | "MULTIPLE_AUDIT_ISSUES" = "RECONCILED";
  let reconciliationNotes: string | null = null;

  if (invoice.historicalTotalAmount !== undefined && invoice.historicalTotalAmount !== null) {
    // Historical stored total exists! STRICTLY PRESERVE IT:
    const histDec = toMoney(invoice.historicalTotalAmount);
    finalTotalAmountDecimal = histDec;

    if (preProcessedLines.length === 0) {
      reconciliationStatus = "PENDING_AUDIT";
      reconciliationNotes = `PENDING_AUDIT: Zero-item invoice with historical total requires review. Historical total (${histDec.toFixed(2)}) preserved.`;
    } else if (!isTaxFullyVerified || hasInvalidQuantity) {
      reconciliationStatus = hasInvalidQuantity && !allValidItemsHaveTax ? "MULTIPLE_AUDIT_ISSUES" : "PENDING_AUDIT";
      reconciliationNotes = `PENDING_AUDIT: Unverified tax metadata or invalid items. Historical total (${histDec.toFixed(2)}) preserved.`;
    } else {
      // Both historical total and newly calculated total exist
      const diff = histDec.sub(candidateTotalDecimal!).abs();
      if (isGreaterThan(diff, new Prisma.Decimal("0.01"))) {
        reconciliationStatus = "DISCREPANCY";
        reconciliationNotes = `DISCREPANCY: Stored total (${histDec.toFixed(2)}) differs from calculated line items sum (${candidateTotalDecimal!.toFixed(2)}). Historical total strictly preserved.`;
      } else {
        reconciliationStatus = "RECONCILED";
        reconciliationNotes = null;
      }
    }
  } else {
    // No historical total existed
    finalTotalAmountDecimal = candidateTotalDecimal;
    if (preProcessedLines.length === 0) {
      reconciliationStatus = "PENDING_AUDIT";
      reconciliationNotes = "PENDING_AUDIT: Zero-item invoice requires review. Authoritative tax amount withheld.";
    } else if (!isTaxFullyVerified || hasInvalidQuantity) {
      reconciliationStatus = hasInvalidQuantity && !allValidItemsHaveTax ? "MULTIPLE_AUDIT_ISSUES" : "PENDING_AUDIT";
      reconciliationNotes = "PENDING_AUDIT: Unverified tax metadata or invalid items. Authoritative total withheld.";
    } else {
      reconciliationStatus = "RECONCILED";
      reconciliationNotes = null;
    }
  }

  return {
    subtotalDecimal,
    discountAmountDecimal: totalDiscountDecimal,
    netAmountDecimal: positiveNet,
    taxRateDecimal: explicitInvoiceTaxRate,
    taxAmountDecimal,
    grandTotalDecimal: finalTotalAmountDecimal,
    candidateTotalDecimal,
    taxStatus,
    reconciliationStatus,
    reconciliationNotes,
    isTaxFullyVerified,
    hasInvalidQuantity,
    lineItems: processedLineItems,

    // Serialized numbers for backward compatibility
    subtotal: serializeMoney(subtotalDecimal) ?? 0,
    discountAmount: serializeMoney(totalDiscountDecimal) ?? 0,
    taxRate: serializeMoney(explicitInvoiceTaxRate),
    tax: serializeMoney(taxAmountDecimal),
    taxAmount: serializeMoney(taxAmountDecimal),
    grandTotal: serializeMoney(finalTotalAmountDecimal),
    candidateTotal: serializeMoney(candidateTotalDecimal),
    totalAmount: serializeMoney(finalTotalAmountDecimal),
  };
}

/**
 * Calculates payments, amount paid, and outstanding balance for an invoice.
 * Handles nullable totalAmount: if total is unknown/unverified, balanceDue is null (withheld).
 * Separates settled funds (PAID/CAPTURED) from unsettled holds (AUTHORIZED) and REFUNDED amounts.
 */
export function calculateOutstandingBalance(
  totalAmount?: MoneyInput | null,
  payments: PaymentRecordInput[] = []
): BalanceResult {
  // Settle lifecycle separation: ONLY genuinely settled 'PAID' payments contribute to settled funds!
  // AUTHORIZED payments are authorization holds, NOT settled funds! REFUNDED payments are separated.
  const settledStatuses = new Set(["PAID"]);
  const authorizedStatuses = new Set(["AUTHORIZED"]);
  const refundedStatuses = new Set(["REFUNDED"]);

  const paidPayments = payments.filter((p) => settledStatuses.has((p.status || "").toUpperCase()));
  const authorizedPayments = payments.filter((p) => authorizedStatuses.has((p.status || "").toUpperCase()));
  const refundedPayments = payments.filter((p) => refundedStatuses.has((p.status || "").toUpperCase()));

  const amountPaidDecimal = paidPayments.reduce<Prisma.Decimal>((sum, p) => {
    return sum.add(toMoney(p.amount));
  }, new Prisma.Decimal(0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const authorizedAmountDecimal = authorizedPayments.reduce<Prisma.Decimal>((sum, p) => {
    return sum.add(toMoney(p.amount));
  }, new Prisma.Decimal(0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const refundedAmountDecimal = refundedPayments.reduce<Prisma.Decimal>((sum, p) => {
    return sum.add(toMoney(p.amount));
  }, new Prisma.Decimal(0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  if (totalAmount === null || totalAmount === undefined) {
    return {
      totalAmountDecimal: null,
      amountPaidDecimal,
      authorizedAmountDecimal,
      refundedAmountDecimal,
      balanceDueDecimal: null,
      isFullyPaid: false,
      isPartiallyPaid: false,

      totalAmount: null,
      amountPaid: serializeMoney(amountPaidDecimal) ?? 0,
      authorizedAmount: serializeMoney(authorizedAmountDecimal) ?? 0,
      refundedAmount: serializeMoney(refundedAmountDecimal) ?? 0,
      balanceDue: null,
    };
  }

  const decTotal = toMoney(totalAmount);
  const rawBalance = decTotal.sub(amountPaidDecimal);
  const balanceDueDecimal = isLessThan(rawBalance, 0)
    ? new Prisma.Decimal(0)
    : rawBalance.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

  const isFullyPaid = isGreaterThanOrEqual(amountPaidDecimal, decTotal) && isGreaterThan(decTotal, 0);
  const isPartiallyPaid = isPositive(amountPaidDecimal) && isLessThan(amountPaidDecimal, decTotal);

  return {
    totalAmountDecimal: decTotal,
    amountPaidDecimal,
    authorizedAmountDecimal,
    refundedAmountDecimal,
    balanceDueDecimal,
    isFullyPaid,
    isPartiallyPaid,

    totalAmount: serializeMoney(decTotal) ?? 0,
    amountPaid: serializeMoney(amountPaidDecimal) ?? 0,
    authorizedAmount: serializeMoney(authorizedAmountDecimal) ?? 0,
    refundedAmount: serializeMoney(refundedAmountDecimal) ?? 0,
    balanceDue: serializeMoney(balanceDueDecimal) ?? 0,
  };
}

/**
 * Derives the consistent invoice status based on balance, amount paid, due date, and current status.
 * Handles nullable totalAmount: if total is unknown, cannot declare PAID/PARTIALLY_PAID.
 */
export function deriveInvoiceStatus(params: {
  totalAmount?: MoneyInput | null;
  amountPaid: MoneyInput;
  dueDate: Date | string;
  currentStatus?: string;
  supportsPartialPaidEnum?: boolean;
}): "DRAFT" | "SENT" | "PAID" | "OVERDUE" | "PARTIALLY_PAID" {
  const { totalAmount, amountPaid, dueDate, currentStatus = "DRAFT", supportsPartialPaidEnum = false } = params;

  const decPaid = toMoney(amountPaid);
  const dueDateTime = new Date(dueDate).getTime();
  const nowTime = Date.now();

  if (totalAmount === null || totalAmount === undefined) {
    // If totalAmount is unknown/unverified, we cannot calculate full or partial payment against a total.
    // If zero paid and past due date, and already sent/issued, mark OVERDUE
    if (isZero(decPaid) && nowTime > dueDateTime && currentStatus !== "DRAFT") {
      return "OVERDUE";
    }
    return (currentStatus as any) || "DRAFT";
  }

  const decTotal = toMoney(totalAmount);

  // If fully paid
  if (isGreaterThanOrEqual(decPaid, decTotal) && isGreaterThan(decTotal, 0)) {
    return "PAID";
  }

  // If partially paid
  if (isPositive(decPaid) && isLessThan(decPaid, decTotal)) {
    if (supportsPartialPaidEnum) {
      return "PARTIALLY_PAID";
    }
    // If PARTIALLY_PAID enum is not yet migrated in database, fall back to SENT if not past due
    return nowTime > dueDateTime ? "OVERDUE" : "SENT";
  }

  // If zero paid and past due date
  if (isZero(decPaid) && nowTime > dueDateTime && currentStatus !== "DRAFT") {
    return "OVERDUE";
  }

  if ((currentStatus === "PAID" || currentStatus === "PARTIALLY_PAID") && isLessThan(decPaid, decTotal)) {
    // If previously marked PAID or PARTIALLY_PAID but paid amount is less than total, re-evaluate
    return isPositive(decPaid) ? (supportsPartialPaidEnum ? "PARTIALLY_PAID" : "SENT") : (nowTime > dueDateTime ? "OVERDUE" : "SENT");
  }

  return (currentStatus as any) || "DRAFT";
}

/**
 * Updates an invoice status in the database.
 */
export async function updateInvoiceStatus(
  invoiceId: string,
  status: InvoiceStatus
) {
  return prisma.invoice.update({
    where: {
      id: invoiceId,
    },
    data: {
      status,
    },
  });
}
