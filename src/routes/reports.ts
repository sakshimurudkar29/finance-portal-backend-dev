import { Router, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { generateCSV } from "../utils/csv";

export const reportsRouter = Router();

interface ReportRequest {
  entity: string;
  format: "csv" | "pdf";
}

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