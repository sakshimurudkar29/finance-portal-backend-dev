import { Router } from "express";
import { z } from "zod";
import { PaymentMethod, PaymentStatus, Prisma } from "@prisma/client";
import crypto from "crypto";
import { prisma } from "../../lib/prisma";
import PDFDocument from "pdfkit";
import { AppError } from "../../shared/error";
import {
  calculateInvoiceTotals,
  updateInvoiceStatus,
} from "../../services/finance/invoiceService";
import { recordManualPayment } from "../../services/finance/paymentCoordinator.service";
import {
  recordInvoiceAudit,
  validateInvoiceStatusTransition,
  getInvoiceAuditHistory,
} from "../../services/finance/invoiceAudit.service";
import { buildActivity } from "../../lib/activityLogger";
import { resolveInvoiceEntity } from "../../services/activityHelper.service";
import { FinanceNotificationAdapter } from "../../services/notification/adapters/financeNotification.adapter";
import { logger } from "../../shared/logger";
import { requirePermission } from "../../middleware/requirePermission";
import { PERMISSIONS } from "../../shared/constants/permissions";

export const invoiceRouter = Router();

const settlementEvidenceSchema = z.object({
  method: z.enum(["CASH", "BANK_TRANSFER", "CHEQUE", "OTHER"]),
  reference: z.string().min(1, "Settlement reference is required when creating a PAID invoice"),
  paidAt: z.string().optional(),
  notes: z.string().optional(),
});

const createInvoiceSchema = z.object({
  clientId: z.string().optional(),
  clientName: z.string(),
  dueDate: z.string(),
  status: z.enum(["DRAFT", "SENT", "PAID", "OVERDUE"]),
  items: z.array(
    z.object({
      description: z.string(),
      quantity: z.number(),
      price: z.number(),
      taxRate: z.number().optional().nullable(),
      discount: z.number().optional().nullable(),
    })
  ),
  taxRate: z.number().optional().nullable(),
  discountType: z.enum(["PERCENTAGE", "FIXED"]).optional().nullable(),
  discountValue: z.number().optional().nullable(),
  settlement: settlementEvidenceSchema.optional(),
});

const recordPaymentSchema = z.object({
  amount: z.number().positive("Payment amount must be greater than 0"),
  method: z.enum(["CASH", "BANK_TRANSFER", "CHEQUE", "OTHER"]).optional().default("CASH"),
  reference: z.string().optional(),
  idempotencyKey: z.string().optional(),
  paidAt: z.string().optional(),
  notes: z.string().optional(),
});

const updateInvoiceSchema = z.object({
  clientId: z.string().optional(),
  clientName: z.string().optional(),
  dueDate: z.string().optional(),
  status: z.enum(["DRAFT", "SENT", "PAID", "OVERDUE"]).optional(),
});

async function validateClient(clientId: string, organizationId: string) {
  const client = await prisma.client.findFirst({
    where: {
      id: clientId,
      organizationId,
    },
  });

  if (!client) {
    throw AppError.badRequest("Invalid clientId.");
  }
}

async function logInvoiceActivity(
  invoiceId: string,
  organizationId: string,
  userId: string,
  type: string,
  message: string,
  metadata: Record<string, any> = {}
) {
  try {
    const entity = await resolveInvoiceEntity(invoiceId, organizationId);
    if (entity) {
      await prisma.activity.create({
        data: buildActivity({
          organizationId,
          entityType: entity.entityType,
          entityId: entity.entityId,
          type,
          message,
          userId,
          metadata: { ...metadata, invoiceId },
        }),
      });
    }
  } catch (e) {
    console.error("Failed to log invoice activity:", e);
  }
}

/**
 * @openapi
 * /finance/invoices/update-invoice/{id}:
 *   patch:
 *     tags:
 *       - Finance
 *     summary: Update invoice
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               clientId:
 *                 type: string
 *               clientName:
 *                 type: string
 *               dueDate:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum:
 *                   - DRAFT
 *                   - SENT
 *                   - PAID
 *                   - OVERDUE
 *     responses:
 *       200:
 *         description: Invoice updated successfully
 *       404:
 *         description: Invoice not found
 */
invoiceRouter.patch("/update-invoice/:id", requirePermission(PERMISSIONS.INVOICES_UPDATE), async (req, res, next) => {
  try {
    const input = updateInvoiceSchema.parse(req.body);

    if (input.clientId) {
      await validateClient(input.clientId, req.user!.organizationId!);
    }

    const invoice = await prisma.invoice.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
      include: {
        payments: true,
      },
    });

    if (!invoice) {
      return res.status(404).json({
        message: "Invoice not found",
      });
    }

    // Protect status transitions against invalid or contradictory mutations
    validateInvoiceStatusTransition(invoice, input.status);

    const executeUpdate = async (tx: Prisma.TransactionClient) => {
      const updated = await tx.invoice.update({
        where: {
          id: req.params.id,
        },
        data: {
          ...(input.clientId && { clientId: input.clientId }),
          ...(input.clientName && { clientName: input.clientName }),
          ...(input.dueDate && { dueDate: new Date(input.dueDate) }),
          ...(input.status && { status: input.status }),
        },
        include: {
          items: true,
        },
      });

      // Track field changes for audit metadata
      const changes: Record<string, { from: any; to: any }> = {};
      if (input.clientName !== undefined && input.clientName !== invoice.clientName) {
        changes.clientName = { from: invoice.clientName, to: input.clientName };
      }
      if (input.clientId !== undefined && input.clientId !== invoice.clientId) {
        changes.clientId = { from: invoice.clientId, to: input.clientId };
      }
      if (input.dueDate !== undefined && new Date(input.dueDate).getTime() !== new Date(invoice.dueDate).getTime()) {
        changes.dueDate = { from: invoice.dueDate, to: new Date(input.dueDate) };
      }
      if (input.status !== undefined && input.status !== invoice.status) {
        changes.status = { from: invoice.status, to: input.status };
      }

      // Record immutable INVOICE_UPDATED audit log within transaction
      await recordInvoiceAudit({
        organizationId: req.user!.organizationId!,
        actorId: req.user!.userId,
        invoiceId: invoice.id,
        action: "INVOICE_UPDATED",
        metadata: {
          changes,
          previousValues: {
            clientName: invoice.clientName,
            dueDate: invoice.dueDate,
            status: invoice.status,
          },
          newValues: {
            clientName: updated.clientName,
            dueDate: updated.dueDate,
            status: updated.status,
          },
          paidAmount: Number(invoice.paidAmount ?? 0),
          balanceDue: invoice.balanceDue !== null ? Number(invoice.balanceDue) : null,
        },
        tx,
      });

      // Record immutable INVOICE_STATUS_CHANGED audit log if status changed
      if (input.status && input.status !== invoice.status) {
        await recordInvoiceAudit({
          organizationId: req.user!.organizationId!,
          actorId: req.user!.userId,
          invoiceId: invoice.id,
          action: "INVOICE_STATUS_CHANGED",
          metadata: {
            fromStatus: invoice.status,
            toStatus: input.status,
            paidAmount: Number(invoice.paidAmount ?? 0),
            balanceDue: invoice.balanceDue !== null ? Number(invoice.balanceDue) : null,
          },
          tx,
        });
      }

      return updated;
    };

    const updatedInvoice =
      typeof (prisma as any).$transaction === "function"
        ? await (prisma as any).$transaction(executeUpdate)
        : await executeUpdate(prisma as any);

    // Log timeline activity for invoice update
    if (input.status && input.status !== invoice.status) {
      await logInvoiceActivity(
        invoice.id,
        req.user!.organizationId!,
        req.user!.userId,
        "INVOICE_STATUS_CHANGED",
        `Invoice status changed from ${invoice.status} to ${input.status}`,
        { fromStatus: invoice.status, toStatus: input.status }
      );
    }

    // Notify via Finance adapter ONLY when resulting status actually becomes OVERDUE
    if (updatedInvoice.status === "OVERDUE" && invoice.status !== "OVERDUE") {
      try {
        const totalAmount = (updatedInvoice.items || []).reduce(
          (sum: number, item: any) => sum + item.quantity * Number(item.price),
          0
        );
        await FinanceNotificationAdapter.notifyInvoiceOverdue({
          organizationId: req.user!.organizationId!,
          invoiceId: updatedInvoice.id,
          invoiceNumber: updatedInvoice.id,
          amount: totalAmount,
          clientName: updatedInvoice.clientName,
          dueDate: updatedInvoice.dueDate,
          createdById: req.user!.userId,
          actorId: req.user!.userId,
        });
      } catch (notifErr: any) {
        logger.error({ err: notifErr?.message, invoiceId: updatedInvoice.id }, "Failed to dispatch invoice overdue notification");
      }
    }

    return res.json(updatedInvoice);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /finance/invoices/create:
 *   post:
 *     tags:
 *       - Finance
 *     summary: Create invoice
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - clientName
 *               - dueDate
 *               - items
 *             properties:
 *               clientId:
 *                 type: string
 *               clientName:
 *                 type: string
 *               dueDate:
 *                 type: string
 *               status:
 *                 type: string
 *                 enum: [DRAFT, SENT, PAID, OVERDUE]
 *               items:
 *                 type: array
 *                 items:
 *                   type: object
 *                   properties:
 *                     description:
 *                       type: string
 *                     quantity:
 *                       type: integer
 *                     price:
 *                       type: number
 *     responses:
 *       201:
 *         description: Invoice created successfully
 */
invoiceRouter.post("/create", requirePermission(PERMISSIONS.INVOICES_CREATE), async (req, res, next) => {
  try {
    const input = createInvoiceSchema.parse(req.body);

    const organizationId = req.user!.organizationId!;

    if (input.clientId) {
      await validateClient(input.clientId, organizationId);
    }

    const totals = calculateInvoiceTotals({
      items: input.items.map((item) => ({
        description: item.description,
        quantity: item.quantity,
        price: item.price,
        taxRate: item.taxRate,
        discount: item.discount,
      })),
      taxRate: input.taxRate,
      discountType: input.discountType as any,
      discountValue: input.discountValue,
    });

    // Strict financial integrity guard on direct PAID creation:
    // Disallow synthetic payment fabrication without documented settlement evidence.
    if (input.status === "PAID") {
      if (
        !input.settlement ||
        !input.settlement.method ||
        !input.settlement.reference ||
        !input.settlement.reference.trim()
      ) {
        throw AppError.badRequest(
          "Direct creation of an invoice with status PAID without documented settlement evidence is prohibited. Please provide settlement details (method and reference) or create the invoice as DRAFT or SENT and record payment via POST /finance/invoices/:id/record-payment."
        );
      }
    }

    const executeCreate = async (tx: Prisma.TransactionClient) => {
      const isInitiallyPaid = input.status === "PAID";
      const effectiveTotalDecimal =
        totals.grandTotalDecimal ?? totals.subtotalDecimal ?? new Prisma.Decimal(0);
      const initialPaidAmount = isInitiallyPaid
        ? effectiveTotalDecimal
        : new Prisma.Decimal(0);
      const initialBalanceDue = isInitiallyPaid
        ? new Prisma.Decimal(0)
        : totals.grandTotalDecimal;

      const createdInvoice = await tx.invoice.create({
        data: {
          organizationId,
          clientId: input.clientId,
          clientName: input.clientName,
          dueDate: new Date(input.dueDate),
          status: input.status,
          subtotal: totals.subtotalDecimal,
          discountAmount: totals.discountAmountDecimal,
          discountType: input.discountType as any,
          discountValue: input.discountValue !== undefined && input.discountValue !== null ? new Prisma.Decimal(input.discountValue) : null,
          taxRate: totals.taxRateDecimal,
          taxAmount: totals.taxAmountDecimal,
          totalAmount: totals.grandTotalDecimal,
          candidateTotalAmount: totals.candidateTotalDecimal,
          paidAmount: initialPaidAmount,
          balanceDue: initialBalanceDue,
          taxStatus: totals.taxStatus as any,
          reconciliationStatus: totals.reconciliationStatus as any,
          reconciliationNotes: totals.reconciliationNotes,
          isLegacyRecord: false,
          items: {
            create: totals.lineItems.map((li, idx) => ({
              description: input.items[idx].description,
              quantity: input.items[idx].quantity,
              price: li.unitPrice,
              discount: li.discountPercentage,
              taxRate: li.taxRate,
              taxAmount: li.taxAmount,
              total: li.totalAmount,
            })),
          },
        },
        include: {
          items: true,
        },
      });

      // If created with status PAID, create legitimate payment record with documented settlement evidence
      if (isInitiallyPaid && typeof (tx as any).payment?.create === "function") {
        const uniqueSuffix = crypto.randomBytes(4).toString("hex");
        const initialPaymentAmount = Number(effectiveTotalDecimal);
        const payment = await (tx as any).payment.create({
          data: {
            invoiceId: createdInvoice.id,
            razorpayOrderId: `manual_order_${Date.now()}_${uniqueSuffix}`,
            amount: initialPaymentAmount,
            currency: "INR",
            method: PaymentMethod.RAZORPAY,
            status: PaymentStatus.PAID,
            lastCheckedAt: new Date(),
          },
        });

        // Record immutable INVOICE_PAYMENT_RECORDED audit log with documented settlement evidence
        await recordInvoiceAudit({
          organizationId,
          actorId: req.user!.userId,
          invoiceId: createdInvoice.id,
          action: "INVOICE_PAYMENT_RECORDED",
          metadata: {
            paymentId: payment.id,
            amount: initialPaymentAmount,
            method: input.settlement!.method,
            reference: input.settlement!.reference,
            paidAt: input.settlement!.paidAt || new Date().toISOString(),
            notes: input.settlement!.notes || "Documented settlement recorded at invoice creation",
            recordedBy: req.user!.userId,
            invoiceStatus: "PAID",
            balanceDueAfter: 0,
            amountPaidAfter: initialPaymentAmount,
          },
          tx,
        });
      }

      // Record immutable INVOICE_CREATED audit log within transaction
      await recordInvoiceAudit({
        organizationId,
        actorId: req.user!.userId,
        invoiceId: createdInvoice.id,
        action: "INVOICE_CREATED",
        metadata: {
          clientName: createdInvoice.clientName,
          dueDate: createdInvoice.dueDate,
          status: createdInvoice.status,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.grandTotal ?? totals.subtotal,
          paidAmount: Number(createdInvoice.paidAmount ?? 0),
          balanceDue: createdInvoice.balanceDue !== null ? Number(createdInvoice.balanceDue) : null,
          itemCount: input.items.length,
        },
        tx,
      });

      return createdInvoice;
    };

    const invoice =
      typeof (prisma as any).$transaction === "function"
        ? await (prisma as any).$transaction(executeCreate)
        : await executeCreate(prisma as any);

    // Log timeline activity for invoice creation
    await logInvoiceActivity(
      invoice.id,
      organizationId,
      req.user!.userId,
      "INVOICE_CREATED",
      `Invoice created for ${input.clientName} (${input.status})`,
      { status: input.status }
    );

    // Notify via Finance adapter
    try {
      const totalAmount = totals.grandTotal ?? input.items.reduce(
        (sum, item) => sum + (item.quantity * Number(item.price)),
        0
      );
      await FinanceNotificationAdapter.notifyInvoiceCreated({
        organizationId,
        invoiceId: invoice.id,
        invoiceNumber: invoice.id,
        amount: totalAmount,
        clientName: invoice.clientName,
        dueDate: invoice.dueDate,
        createdById: req.user!.userId,
        actorId: req.user!.userId,
      });
    } catch (notifErr: any) {
      logger.error({ err: notifErr?.message, invoiceId: invoice.id }, "Failed to dispatch invoice created notification");
    }

    return res.status(201).json(invoice);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /finance/invoices/{id}/record-payment:
 *   post:
 *     tags:
 *       - Finance
 *     summary: Record an offline manual payment (Cash, Bank Transfer, Cheque, Other)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         description: Invoice ID
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - amount
 *             properties:
 *               amount:
 *                 type: number
 *                 description: Payment amount
 *               method:
 *                 type: string
 *                 enum: [CASH, BANK_TRANSFER, CHEQUE, OTHER]
 *               reference:
 *                 type: string
 *                 description: External reference, cheque number, or transaction ID
 *               paidAt:
 *                 type: string
 *                 description: ISO date of payment
 *               notes:
 *                 type: string
 *     responses:
 *       200:
 *         description: Payment recorded and invoice balance updated successfully
 *       400:
 *         description: Invalid amount, overpayment, or invoice already paid
 *       404:
 *         description: Invoice not found
 */
invoiceRouter.post("/:id/record-payment", requirePermission(PERMISSIONS.INVOICES_UPDATE), async (req, res, next) => {
  try {
    const input = recordPaymentSchema.parse(req.body);

    const idempotencyHeader = req.get("Idempotency-Key") || (req.headers["x-idempotency-key"] as string | undefined);
    const idempotencyKey = idempotencyHeader?.trim() || input.idempotencyKey?.trim() || undefined;

    const settlement = await recordManualPayment({
      invoiceId: req.params.id,
      organizationId: req.user!.organizationId!,
      amount: input.amount,
      method: input.method,
      reference: input.reference,
      idempotencyKey,
      paidAt: input.paidAt ? new Date(input.paidAt) : new Date(),
      notes: input.notes,
      userId: req.user?.userId,
    });

    // Log timeline activity and notify ONLY for newly recorded settlements (prevent duplicate notifications)
    if (!settlement.alreadySettled) {
      await logInvoiceActivity(
        req.params.id,
        req.user!.organizationId!,
        req.user!.userId,
        "PAYMENT_RECORDED",
        `Manual payment of ₹${input.amount} recorded via ${input.method}`,
        { amount: input.amount, method: input.method, reference: input.reference, paymentId: settlement.payment.id }
      );

      // Notify via Finance adapter
      try {
        await FinanceNotificationAdapter.notifyPaymentReceived({
          organizationId: req.user!.organizationId!,
          paymentId: settlement.payment.id,
          invoiceId: req.params.id,
          amount: input.amount,
          currency: "INR",
          actorId: req.user?.userId,
        });
      } catch (notifErr: any) {
        logger.error({ err: notifErr?.message, paymentId: settlement.payment.id }, "Failed to dispatch payment received notification");
      }
    }

    const message = settlement.alreadySettled
      ? "Payment was already recorded (idempotent replay)."
      : (settlement.isFullyPaid ? "Payment recorded. Invoice is now fully paid." : "Payment recorded. Outstanding balance updated.");

    return res.status(200).json({
      success: true,
      message,
      data: {
        payment: settlement.payment,
        invoice: settlement.invoice,
        amountPaid: settlement.amountPaid,
        balanceDue: settlement.balanceDue,
        invoiceStatus: settlement.invoiceStatus,
        isFullyPaid: settlement.isFullyPaid,
        isPartiallyPaid: settlement.isPartiallyPaid,
        alreadySettled: settlement.alreadySettled,
      },
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /finance/invoices/history/{id}:
 *   get:
 *     tags:
 *       - Finance
 *     summary: Get immutable audit history for an invoice
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Audit history fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Invoice not found
 */
invoiceRouter.get("/history/:id", requirePermission(PERMISSIONS.INVOICES_VIEW), async (req, res, next) => {
  try {
    const history = await getInvoiceAuditHistory(req.params.id, req.user!.organizationId!);
    return res.json({ success: true, data: history });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /finance/invoices/{id}/history:
 *   get:
 *     tags:
 *       - Finance
 *     summary: Get immutable audit history for an invoice (REST alias)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Audit history fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Invoice not found
 */
invoiceRouter.get("/:id/history", requirePermission(PERMISSIONS.INVOICES_VIEW), async (req, res, next) => {
  try {
    const history = await getInvoiceAuditHistory(req.params.id, req.user!.organizationId!);
    return res.json({ success: true, data: history });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /finance/invoices/get-invoices:
 *   get:
 *     tags:
 *       - Finance
 *     summary: Get all invoices
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Invoices fetched successfully
 */
invoiceRouter.get("/get-invoices", requirePermission(PERMISSIONS.INVOICES_VIEW), async (req, res, next) => {
  try {
    const { reconciliationStatus, status } = req.query;
    const where: any = {
      organizationId: req.user!.organizationId!,
    };

    if (reconciliationStatus && typeof reconciliationStatus === "string") {
      where.reconciliationStatus = reconciliationStatus;
    }

    if (status && typeof status === "string") {
      where.status = status;
    }

    const invoices = await prisma.invoice.findMany({
      where,
      include: {
        items: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(invoices);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /finance/invoices/get-invoice/{id}:
 *   get:
 *     tags:
 *       - Finance
 *     summary: Get invoice by id
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Invoice fetched successfully
 *       404:
 *         description: Invoice not found
 */
invoiceRouter.get("/get-invoice/:id", requirePermission(PERMISSIONS.INVOICES_VIEW), async (req, res, next) => {
  try {
    const invoice = await prisma.invoice.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
      include: {
        items: true,
      },
    });

    if (!invoice) {
      return res.status(404).json({
        message: "Invoice not found",
      });
    }

    return res.json(invoice);
  } catch (err) {
    next(err);
  }
});

/**
 * @openapi
 * /finance/invoices/{id}/pdf:
 *   get:
 *     tags:
 *       - Finance
 *     summary: Download invoice PDF
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Invoice PDF generated successfully
 *       404:
 *         description: Invoice not found
 */
invoiceRouter.get("/:id/pdf", requirePermission(PERMISSIONS.INVOICES_VIEW), async (req, res, next) => {
  try {
    const invoice = await prisma.invoice.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
      include: {
        items: true,
      },
    });

    if (!invoice) {
      return res.status(404).json({
        message: "Invoice not found",
      });
    }

    const doc = new PDFDocument();

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=invoice-${invoice.id}.pdf`
    );

    doc.pipe(res);

    const left = 50;
    const right = 550;
    let y = 50;


      const formatCurrency = (amount: number) =>
  `Rs. ${amount.toFixed(2)}`;
     

    // ===========================
    // HEADER
    // ===========================

    doc
      .font("Helvetica-Bold")
      .fontSize(26)
      .fillColor("#1f4e79")
      .text("ZYORIS", left, y, {
        width: 500,
        align: "center",
      });

    y += 30;

    doc
      .font("Helvetica")
      .fontSize(11)
      .fillColor("black")
      .text("Enterprise CRM Platform", left, y, {
        width: 500,
        align: "center",
      });

    y += 25;

    doc
      .moveTo(left, y)
      .lineTo(right, y)
      .lineWidth(1.5)
      .strokeColor("#1f4e79")
      .stroke();

    y += 25;

    // ===========================
    // TITLE
    // ===========================

    doc
      .font("Helvetica-Bold")
      .fontSize(22)
      .fillColor("#1f4e79")
      .text("INVOICE", left, y);

    y += 35;

    // ===========================
    // LEFT DETAILS
    // ===========================

    doc
      .font("Helvetica-Bold")
      .fontSize(11)
      .fillColor("black")
      .text("Invoice ID:", left, y);

    doc.font("Helvetica").text(invoice.id, 140, y);

    y += 20;

  doc.font("Helvetica-Bold").text("Client:", left, y);
doc.font("Helvetica").text(invoice.clientName, 140, y);

y += 20;

doc.font("Helvetica-Bold").text("Status:", left, y);
doc.font("Helvetica").text(invoice.status, 140, y);

// ===========================
// RIGHT DETAILS
// ===========================

let rightY = 140;

doc.font("Helvetica-Bold").text("Issue Date:", 350, rightY);
doc.font("Helvetica").text(invoice.createdAt.toLocaleDateString(), 440, rightY);

rightY += 20;

doc.font("Helvetica-Bold").text("Due Date:", 350, rightY);
doc.font("Helvetica").text(invoice.dueDate.toLocaleDateString(), 440, rightY);

// Start Bill To below both sections
y += 40;
y = Math.max(y, rightY + 35);

// ===========================
// BILL TO
// ===========================

doc.font("Helvetica-Bold").fontSize(12).text("Bill To", left, y);

y += 20;

doc.font("Helvetica").fontSize(11).text(invoice.clientName, left, y);

y += 25;

    // ===========================
    // TABLE HEADER
    // ===========================

    doc.rect(left, y, 500, 25).fill("#1f4e79");

doc
  .fillColor("white")
  .font("Helvetica-Bold")
  .fontSize(11);

doc.text("Description", 60, y + 7, { lineBreak: false });
doc.text("Qty", 300, y + 7, { lineBreak: false });
doc.text("Price", 360, y + 7, { lineBreak: false });
doc.text("Total", 460, y + 7);

doc.fillColor("black");
    y += 25;

    // ===========================
    // TABLE ROWS
    // ===========================

   const totals = calculateInvoiceTotals(invoice);

const subtotal = totals.subtotal;

doc.fillColor("black");

invoice.items.forEach((item, index) => {
  const itemPrice = Number(item.price);
  const amount = item.quantity * itemPrice;

      if (index % 2 === 0) {
       doc.save();
doc.rect(left, y, 500, 25).fill("#f4f4f4");
doc.restore();
doc.fillColor("black");
      }

      doc.font("Helvetica");

    doc.text(item.description, 60, y + 7, {
  width: 220,
  ellipsis: true,
  lineBreak: false,
});
     doc.text(item.quantity.toString(), 300, y + 7, {
  width: 40,
  align: "center",
  lineBreak: false,
});
      doc.text(formatCurrency(itemPrice), 360, y + 7, {
  width: 80,
  align: "right",
  lineBreak: false,
});
     doc.text(formatCurrency(amount), 450, y + 7, {
  width: 90,
  align: "right",
});

      y += 25;
    });

    // ===========================
    // TOTALS
    // ===========================

    const isVerified = totals.isTaxFullyVerified && totals.grandTotal !== null;
    const taxLabel = totals.taxStatus === "EXEMPT"
      ? "Tax (Exempt 0%)"
      : (totals.taxRate !== null ? `Tax (${totals.taxRate}%)` : "Tax");

    y += 20;

    doc.moveTo(320, y).lineTo(550, y).strokeColor("#999").stroke();

    y += 15;

    doc.font("Helvetica");

    doc.text("Subtotal", 340, y);
    doc.text(formatCurrency(subtotal), 450, y, {
      width: 90,
      align: "right",
    });

    y += 20;

    if (isVerified) {
      doc.text(taxLabel, 340, y);
      doc.text(formatCurrency(totals.tax ?? 0), 450, y, {
        width: 90,
        align: "right",
      });
    } else {
      doc.text("Tax", 340, y);
      doc.text("UNVERIFIED", 450, y, {
        width: 90,
        align: "right",
      });
    }

    y += 30;

    doc.rect(330, y - 5, 220, 30).fill(isVerified ? "#1f4e79" : "#7f8c8d");

    doc.fillColor("white").font("Helvetica-Bold").fontSize(14);

    if (isVerified) {
      doc.text("Grand Total", 340, y + 4);
      doc.text(formatCurrency(totals.grandTotal!), 430, y + 4, {
        width: 110,
        align: "right",
      });
    } else {
      doc.text("Total", 340, y + 4);
      doc.text("PENDING AUDIT", 430, y + 4, {
        width: 110,
        align: "right",
      });
    }

    doc.fillColor("black");

    // ===========================
    // FOOTER
    // ===========================

    y += 70;

    doc.fillColor("black");

    doc.moveTo(left, y).lineTo(right, y).strokeColor("#cccccc").stroke();

    y += 15;

   doc
  .font("Helvetica")
  .fontSize(10)
  .fillColor("#555555");

doc.text("Thank you for choosing Zyoris.", left, y, {
  width: 500,
  align: "center",
  lineBreak: false,
});

    y += 15;

    doc.text(
      "This is a computer generated invoice. No signature is required.",
      left,
      y,
      {
        width: 500,
        align: "center",
      }
    );

    doc.end();
  } catch (err) {
    next(err);
  }
});
