import express from "express";
import request from "supertest";

const mockPrisma = {
  invoice: {
    findMany: jest.fn(),
  },
};

jest.mock("../../src/lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../../src/middleware/requirePermission", () => ({
  requirePermission: () => (req: any, _res: any, next: any) => {
    req.user = { userId: "user-1", organizationId: "org-1", role: "ADMIN" };
    next();
  },
}));

import { reportsRouter } from "../../src/routes/reports";

const app = express();
app.use(express.json());
app.use("/reports", reportsRouter);

describe("Invoice CSV/PDF Reports Export Verification", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("exports invoices CSV with all persistent financial fields and headers", async () => {
    mockPrisma.invoice.findMany.mockResolvedValue([
      {
        id: "inv-101",
        clientName: "Acme Corp",
        status: "PARTIALLY_PAID",
        subtotal: 1000.0,
        taxAmount: 180.0,
        discountAmount: 50.0,
        totalAmount: 1130.0,
        paidAmount: 500.0,
        balanceDue: 630.0,
        dueDate: new Date("2026-12-31T00:00:00.000Z"),
        createdAt: new Date("2026-11-01T00:00:00.000Z"),
      },
    ]);

    const res = await request(app)
      .post("/reports/generate")
      .send({ entity: "invoices", format: "csv" })
      .expect(200);

    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.text).toContain("subtotal");
    expect(res.text).toContain("taxAmount");
    expect(res.text).toContain("discountAmount");
    expect(res.text).toContain("totalAmount");
    expect(res.text).toContain("paidAmount");
    expect(res.text).toContain("balanceDue");
    expect(res.text).toContain("currency");
    expect(res.text).toContain("1130");
    expect(res.text).toContain("500");
    expect(res.text).toContain("630");
    expect(res.text).toContain("INR");
  });

  it("exports invoices empty CSV with all persistent financial field headers", async () => {
    mockPrisma.invoice.findMany.mockResolvedValue([]);

    const res = await request(app)
      .post("/reports/generate")
      .send({ entity: "invoices", format: "csv" })
      .expect(200);

    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.text).toBe(
      "id,clientName,status,subtotal,taxAmount,discountAmount,totalAmount,paidAmount,balanceDue,currency,dueDate,createdAt\n"
    );
  });

  it("exports invoices PDF successfully with application/pdf content type", async () => {
    mockPrisma.invoice.findMany.mockResolvedValue([
      {
        id: "inv-102",
        clientName: "Beta LLC",
        status: "OVERDUE",
        totalAmount: 2500.0,
        paidAmount: 0.0,
        balanceDue: 2500.0,
        dueDate: new Date("2026-11-15T00:00:00.000Z"),
      },
    ]);

    const res = await request(app)
      .post("/reports/generate")
      .send({ entity: "invoices", format: "pdf" })
      .expect(200);

    expect(res.headers["content-type"]).toContain("application/pdf");
    expect(res.headers["content-disposition"]).toContain("attachment; filename=invoices-");
  });
});
