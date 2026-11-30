import { InvoiceStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { scrubSensitiveMetadata } from "../../shared/utils/metadataScrubber";

export type InvoiceAuditAction =
  | "INVOICE_CREATED"
  | "INVOICE_UPDATED"
  | "INVOICE_STATUS_CHANGED"
  | "INVOICE_PAYMENT_RECORDED";

export interface InvoiceAuditRecordInput {
  organizationId: string;
  actorId?: string | null;
  invoiceId: string;
  action: InvoiceAuditAction;
  metadata?: Record<string, any>;
  tx?: Prisma.TransactionClient;
}

export interface InvoiceStateForValidation {
  id?: string;
  status: InvoiceStatus | string;
  paidAmount?: Prisma.Decimal | number | null;
  balanceDue?: Prisma.Decimal | number | null;
  totalAmount?: Prisma.Decimal | number | null;
  payments?: Array<{ status: string; amount?: any }>;
}

/**
 * Validates invoice lifecycle status mutations.
 * Prevents invalid or contradictory status transitions:
 * - Paid or partially paid invoices cannot be reset to DRAFT.
 * - Fully paid invoices cannot be marked OVERDUE or reverted to SENT.
 * - Unpaid or partially paid invoices cannot be manually forced to PAID when balance is outstanding.
 */
export function validateInvoiceStatusTransition(
  currentInvoice: InvoiceStateForValidation,
  targetStatus?: InvoiceStatus | string
): void {
  if (!targetStatus || targetStatus === currentInvoice.status) {
    return;
  }

  const paidAmount = Number(currentInvoice.paidAmount ?? 0);
  const balanceDue =
    currentInvoice.balanceDue !== null && currentInvoice.balanceDue !== undefined
      ? Number(currentInvoice.balanceDue)
      : null;
  const hasSettledPayments =
    paidAmount > 0 ||
    Boolean(
      currentInvoice.payments &&
        currentInvoice.payments.some((p) => p.status === "PAID")
    );

  // 1. Reverting paid or partially paid invoices to DRAFT is strictly forbidden
  if (targetStatus === "DRAFT" && hasSettledPayments) {
    throw AppError.badRequest(
      "Cannot revert a paid or partially paid invoice to DRAFT."
    );
  }

  // 2. Fully paid invoices cannot be marked OVERDUE
  const isFullyPaid =
    currentInvoice.status === "PAID" ||
    (balanceDue !== null && balanceDue === 0 && paidAmount > 0);

  if (targetStatus === "OVERDUE" && isFullyPaid) {
    throw AppError.badRequest("Fully paid invoice cannot be marked OVERDUE.");
  }

  // 3. Fully paid invoices cannot be reverted to SENT
  if (targetStatus === "SENT" && isFullyPaid) {
    throw AppError.badRequest("Fully paid invoice cannot be reverted to SENT.");
  }

  // 4. Invoices with outstanding balances cannot be manually patched to PAID without payment settlement
  if (targetStatus === "PAID" && balanceDue !== null && balanceDue > 0) {
    throw AppError.badRequest(
      "Cannot mark invoice as PAID while balance is outstanding. Please record payment through settlement."
    );
  }
}

/**
 * Records an immutable AuditLog entry for an invoice lifecycle mutation.
 * Ensures metadata is scrubbed of sensitive credentials or secrets.
 * Must be executed within the database transaction for transactional atomicity.
 */
export async function recordInvoiceAudit(
  input: InvoiceAuditRecordInput
): Promise<any> {
  const client = input.tx || prisma;

  if (!client || typeof (client as any).auditLog?.create !== "function") {
    return null;
  }

  const rawMetadata = input.metadata || {};
  const scrubbed = scrubSensitiveMetadata(rawMetadata);

  const payload: Record<string, any> = {
    ...scrubbed,
    entityType: "Invoice",
    entityId: input.invoiceId,
    invoiceId: input.invoiceId,
  };

  try {
    const log = await (client as any).auditLog.create({
      data: {
        organizationId: input.organizationId,
        userId: input.actorId || null,
        action: input.action,
        metadata: payload,
      },
    });
    return log;
  } catch (err) {
    console.error("Failed to record invoice audit log:", err);
    throw err; // Re-throw so transaction rolls back if audit logging fails
  }
}

/**
 * Retrieves the immutable audit log trail for a specific invoice.
 * Strictly enforces organization-level tenant boundary.
 */
export async function getInvoiceAuditHistory(
  invoiceId: string,
  organizationId: string,
  txClient?: Prisma.TransactionClient
): Promise<any[]> {
  const client = txClient || prisma;

  // 1. Verify invoice existence and tenant boundary
  const invoice = await client.invoice.findFirst({
    where: {
      id: invoiceId,
      organizationId,
    },
    select: { id: true, organizationId: true },
  });

  if (!invoice) {
    throw AppError.notFound("Invoice not found.");
  }

  if (typeof (client as any).auditLog?.findMany !== "function") {
    return [];
  }

  // 2. Fetch all financial audit logs for this organization
  const logs = await (client as any).auditLog.findMany({
    where: {
      organizationId,
      action: {
        in: [
          "INVOICE_CREATED",
          "INVOICE_UPDATED",
          "INVOICE_STATUS_CHANGED",
          "INVOICE_PAYMENT_RECORDED",
        ],
      },
    },
    orderBy: { createdAt: "desc" },
  });

  // 3. Filter strictly by invoiceId matching in metadata
  return (logs || []).filter((l: any) => {
    const meta = l.metadata as Record<string, any> | null;
    return meta && (meta.invoiceId === invoiceId || meta.entityId === invoiceId);
  });
}
