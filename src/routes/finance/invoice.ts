import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import PDFDocument from "pdfkit";
import { AppError } from "../../shared/error";
import {
  calculateInvoiceTotals,
  updateInvoiceStatus,
} from "../../services/finance/invoiceService";
import { buildActivity } from "../../lib/activityLogger";
import { resolveInvoiceEntity } from "../../services/activityHelper.service";
import { FinanceNotificationAdapter } from "../../services/notification/adapters/financeNotification.adapter";
import { logger } from "../../shared/logger";

export const invoiceRouter = Router();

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
    })
  ),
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
invoiceRouter.patch("/update-invoice/:id", async (req, res, next) => {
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
    });

    if (!invoice) {
      return res.status(404).json({
        message: "Invoice not found",
      });
    }

    const updatedInvoice = await prisma.invoice.update({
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
          (sum, item) => sum + item.quantity * item.price,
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
invoiceRouter.post("/create", async (req, res, next) => {
  try {
    const input = createInvoiceSchema.parse(req.body);

    const organizationId = req.user!.organizationId!;

    if (input.clientId) {
      await validateClient(input.clientId, organizationId);
    }

    const invoice = await prisma.invoice.create({
      data: {
        organizationId,
        clientId: input.clientId,
        clientName: input.clientName,
        dueDate: new Date(input.dueDate),
        status: input.status,
        items: {
          create: input.items,
        },
      },
      include: {
        items: true,
      },
    });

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
      const totalAmount = input.items.reduce(
        (sum, item) => sum + (item.quantity * item.price),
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
invoiceRouter.get("/get-invoices", async (req, res, next) => {
  try {
    const invoices = await prisma.invoice.findMany({
      where: {
        organizationId: req.user!.organizationId!,
      },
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
invoiceRouter.get("/get-invoice/:id", async (req, res, next) => {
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
invoiceRouter.get("/:id/pdf", async (req, res, next) => {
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
  const amount = item.quantity * item.price;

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
      doc.text(formatCurrency(item.price), 360, y + 7, {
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

  const tax = totals.tax;
const grandTotal = totals.grandTotal;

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

    doc.text("Tax (18%)", 340, y);
    doc.text(formatCurrency(tax), 450, y, {
      width: 90,
      align: "right",
    });

    y += 30;

    doc.rect(330, y - 5, 220, 30).fill("#1f4e79");

    doc.fillColor("white").font("Helvetica-Bold").fontSize(14);

    doc.text("Grand Total", 340, y + 4);

    doc.text(formatCurrency(grandTotal), 430, y + 4, {
      width: 110,
      align: "right",
    });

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
