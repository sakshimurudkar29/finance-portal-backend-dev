import { Router, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { generateCSV } from "../utils/csv";
import PDFDocument from "pdfkit";

export const reportsRouter = Router();

interface ReportRequest {
  entity: string;
  format: "csv" | "pdf";
}


/**
 * @swagger
 * /reports/generate:
 *   post:
 *     summary: Generate CSV or PDF reports
 *     tags: [Reports]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               entity:
 *                 type: string
 *                 enum:
 *                   - leads
 *                   - deals
 *                   - invoices
 *                   - expenses
 *                   - attendance
 *               format:
 *                 type: string
 *                 enum:
 *                   - csv
 *                   - pdf
 *     responses:
 *       200:
 *         description: Report generated successfully
 *       400:
 *         description: Invalid request
 *       500:
 *         description: Internal server error
 */
reportsRouter.post(
  "/generate",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { entity, format } = req.body as ReportRequest;

      const allowedEntities = [
        "leads",
        "deals",
        "invoices",
        "expenses",
        "attendance",
      ];

      if (!allowedEntities.includes(entity)) {
        res.status(400).json({
          error: "Invalid entity",
        });
        return;
      }

      if (!["csv", "pdf"].includes(format)) {
        res.status(400).json({
          error: "Invalid format",
        });
        return;
      }

      // LEADS CSV REPORT
      if (entity === "leads" && format === "csv") {
        const leads = await prisma.lead.findMany();

        const formatted = leads.map((lead) => ({
          id: lead.id,
          name: lead.name,
          email: lead.email || "",
          phone: lead.phone || "",
          company: lead.company || "",
          city: lead.city || "",
          status: lead.status,
          createdAt: lead.createdAt?.toISOString() || "",
        }));

        if (formatted.length === 0) {
          const emptyCSV =
            "id,name,email,phone,company,city,status,createdAt\n";

          res.header("Content-Type", "text/csv");
          res.attachment(`leads-${Date.now()}.csv`);
          res.send(emptyCSV);
          return;
        }

        const csv = generateCSV(formatted);

        res.header("Content-Type", "text/csv");
        res.attachment(`leads-${Date.now()}.csv`);
        res.send(csv);
        return;
      }

      // LEADS PDF REPORT
if (entity === "leads" && format === "pdf") {
  const leads = await prisma.lead.findMany();

  const doc = new PDFDocument();

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=leads-${Date.now()}.pdf`
  );

  doc.pipe(res);

  doc.fontSize(20).text("Leads Report", {
    align: "center",
  });

  doc.moveDown();

  leads.forEach((lead, index) => {
    doc.fontSize(12).text(
      `${index + 1}. ${lead.name} | ${lead.email || ""} | ${
        lead.phone || ""
      } | ${lead.status}`
    );

    doc.moveDown(0.5);
  });

  doc.end();

  return;
}

// DEALS PDF REPORT
if (entity === "deals" && format === "pdf") {
  const deals = await prisma.deal.findMany({
    include: {
      contact: true,
      company: true,
      assignedTo: true,
    },
  });

  const doc = new PDFDocument();

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=deals-${Date.now()}.pdf`
  );

  doc.pipe(res);

  doc.fontSize(20).text("Deals Report", {
    align: "center",
  });

  doc.moveDown();

  deals.forEach((deal, index) => {
    doc.fontSize(12).text(
      `${index + 1}. ${deal.name} | ₹${deal.amount} | ${deal.stage}`
    );

    doc.moveDown(0.5);
  });

  doc.end();

  return;
}

// INVOICES PDF REPORT
if (entity === "invoices" && format === "pdf") {
  const invoices = await prisma.invoice.findMany();

  const doc = new PDFDocument();

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=invoices-${Date.now()}.pdf`
  );

  doc.pipe(res);

  doc.fontSize(20).text("Invoices Report", {
    align: "center",
  });

  doc.moveDown();

  invoices.forEach((invoice, index) => {
    doc.fontSize(12).text(
      `${index + 1}. ${invoice.clientName} | ${invoice.status} | Due: ${invoice.dueDate.toDateString()}`
    );

    doc.moveDown(0.5);
  });

  doc.end();

  return;
}

// EXPENSES PDF REPORT
if (entity === "expenses" && format === "pdf") {
  const expenses = await prisma.expense.findMany();

  const doc = new PDFDocument();

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=expenses-${Date.now()}.pdf`
  );

  doc.pipe(res);

  doc.fontSize(20).text("Expenses Report", {
    align: "center",
  });

  doc.moveDown();

  if (expenses.length === 0) {
    doc.fontSize(12).text("No expense records found.");
  }

  expenses.forEach((expense, index) => {
    doc.fontSize(12).text(
      `${index + 1}. ${expense.sourceSystem} | ${expense.amount} ${expense.currency} | ${expense.category || "N/A"}`
    );

    doc.moveDown(0.5);
  });

  doc.end();

  return;
}

// ATTENDANCE PDF REPORT
if (entity === "attendance" && format === "pdf") {
  const attendance = await prisma.attendance.findMany();

  const doc = new PDFDocument();

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=attendance-${Date.now()}.pdf`
  );

  doc.pipe(res);

  doc.fontSize(20).text("Attendance Report", {
    align: "center",
  });

  doc.moveDown();

  if (attendance.length === 0) {
    doc.fontSize(12).text("No attendance records found.");
  }

  attendance.forEach((record, index) => {
    doc.fontSize(12).text(
      `${index + 1}. Employee: ${record.employeeId}`
    );

    doc.fontSize(10).text(
      `Date: ${record.attendanceDate.toDateString()}`
    );

    doc.fontSize(10).text(
      `Check In: ${record.checkIn ? record.checkIn.toISOString() : "N/A"}`
    );

    doc.fontSize(10).text(
      `Check Out: ${record.checkOut ? record.checkOut.toISOString() : "N/A"}`
    );

    doc.moveDown();
  });

  doc.end();

  return;
}



      // DEALS CSV REPORT
      if (entity === "deals" && format === "csv") {
        const deals = await prisma.deal.findMany({
          include: {
            contact: true,
            company: true,
            assignedTo: true,
          },
        });

        const formatted = deals.map((deal) => ({
          id: deal.id,
          name: deal.name,
          amount: deal.amount,
          stage: deal.stage,
          contact: deal.contact?.name || "",
          company: deal.company?.name || "",
          assignedTo: deal.assignedTo?.name || "",
          createdAt: deal.createdAt?.toISOString() || "",
        }));

        if (formatted.length === 0) {
          const emptyCSV =
            "id,name,amount,stage,contact,company,assignedTo,createdAt\n";

          res.header("Content-Type", "text/csv");
          res.attachment(`deals-${Date.now()}.csv`);
          res.send(emptyCSV);
          return;
        }

        const csv = generateCSV(formatted);

        res.header("Content-Type", "text/csv");
        res.attachment(`deals-${Date.now()}.csv`);
        res.send(csv);
        return;
      }

      // INVOICES CSV REPORT
      if (entity === "invoices" && format === "csv") {
        const invoices = await prisma.invoice.findMany();

        const formatted = invoices.map((invoice) => ({
          id: invoice.id,
          clientName: invoice.clientName,
          status: invoice.status,
          dueDate: invoice.dueDate?.toISOString() || "",
          createdAt: invoice.createdAt?.toISOString() || "",
        }));

        if (formatted.length === 0) {
          const emptyCSV =
            "id,clientName,status,dueDate,createdAt\n";

          res.header("Content-Type", "text/csv");
          res.attachment(`invoices-${Date.now()}.csv`);
          res.send(emptyCSV);
          return;
        }

        const csv = generateCSV(formatted);

        res.header("Content-Type", "text/csv");
        res.attachment(`invoices-${Date.now()}.csv`);
        res.send(csv);
        return;
      }

      // EXPENSES CSV REPORT
      if (entity === "expenses" && format === "csv") {
        const expenses = await prisma.expense.findMany();

        const formatted = expenses.map((expense) => ({
          id: expense.id,
          sourceSystem: expense.sourceSystem,
          amount: expense.amount,
          currency: expense.currency,
          category: expense.category || "",
          date: expense.date?.toISOString() || "",
          createdAt: expense.createdAt?.toISOString() || "",
        }));

        if (formatted.length === 0) {
          const emptyCSV =
            "id,sourceSystem,amount,currency,category,date,createdAt\n";

          res.header("Content-Type", "text/csv");
          res.attachment(`expenses-${Date.now()}.csv`);
          res.send(emptyCSV);
          return;
        }

        const csv = generateCSV(formatted);

        res.header("Content-Type", "text/csv");
        res.attachment(`expenses-${Date.now()}.csv`);
        res.send(csv);
        return;
      }

      // ATTENDANCE CSV REPORT
      if (entity === "attendance" && format === "csv") {
        const attendance = await prisma.attendance.findMany({
          include: {
            employee: true,
          },
        });

        const formatted = attendance.map((record) => ({
          id: record.id,
          employeeId: record.employeeId,
          attendanceDate:
            record.attendanceDate?.toISOString() || "",
          checkIn: record.checkIn?.toISOString() || "",
          checkOut: record.checkOut?.toISOString() || "",
          createdAt: record.createdAt?.toISOString() || "",
        }));

        if (formatted.length === 0) {
         const emptyCSV =
  "id,employeeId,attendanceDate,checkIn,checkOut,createdAt\n";

          res.header("Content-Type", "text/csv");
          res.attachment(`attendance-${Date.now()}.csv`);
          res.send(emptyCSV);
          return;
        }

        const csv = generateCSV(formatted);

        res.header("Content-Type", "text/csv");
        res.attachment(`attendance-${Date.now()}.csv`);
        res.send(csv);
        return;
      }

      res.status(501).json({
        success: false,
        message: `${entity} ${format} report not implemented yet`,
      });
    } catch (error) {
      console.error("REPORT ERROR:");
      console.error(error);

      res.status(500).json({
        error: "Failed to generate report",
        details: String(error),
      });
    }
  }
);