import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import PDFDocument from "pdfkit";
import { AppError } from "../../shared/error";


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


/**
 * @openapi
 * /finance/invoices/update-invoice/{id}:
 *   patch:
 *     tags: [Finance]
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
 *                 enum: [DRAFT, SENT, PAID, OVERDUE]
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

    return res.json(updatedInvoice);
  } catch (err) {
    next(err);
  }
});


/**
 * @openapi
 * /finance/invoices/create:
 *   post:
 *     tags: [Finance]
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

return res.status(201).json(invoice);

  } catch (err) {
    next(err);
  }
});



/**
 * @openapi
 * /finance/invoices/get-invoices:
 *   get:
 *     tags: [Finance]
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
 *     tags: [Finance]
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
 *     tags: [Finance]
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

    res.setHeader(
      "Content-Type",
      "application/pdf"
    );

    res.setHeader(
      "Content-Disposition",
      `attachment; filename=invoice-${invoice.id}.pdf`
    );

    doc.pipe(res);

    doc.fontSize(20).text("Invoice");
    doc.moveDown();

    doc.text(`Invoice ID: ${invoice.id}`);
    doc.text(`Client: ${invoice.clientName}`);
    doc.text(`Status: ${invoice.status}`);
    doc.text(`Due Date: ${invoice.dueDate.toDateString()}`);

    doc.moveDown();
    doc.text("Items:");

    let total = 0;

    invoice.items.forEach((item) => {
      const amount = item.quantity * item.price;
      total += amount;

      doc.text(
        `${item.description} - Qty: ${item.quantity} - Price: ${item.price} - Total: ${amount}`
      );
    });

    doc.moveDown();
    doc.fontSize(16).text(`Grand Total: ${total}`);

    doc.end();
  } catch (err) {
    next(err);
  }
});
