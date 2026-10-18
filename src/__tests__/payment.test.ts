import crypto from "crypto";
import express from "express";
import request from "supertest";

const mockPrisma = {
  $queryRaw: jest.fn(),

  user: {
    findUnique: jest.fn().mockResolvedValue({
      isActive: true,
      isSuspended: false,
      organizationId: "org-1",
    }),
  },

  payment: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), count: jest.fn(), aggregate: jest.fn(), groupBy: jest.fn(), create: jest.fn(), update: jest.fn() },
  invoice: { findFirst: jest.fn(), findUnique: jest.fn(), findMany: jest.fn(), update: jest.fn() },
  paymentEvent: { findMany: jest.fn(), create: jest.fn() },
  paymentWebhookEvent: { create: jest.fn(), update: jest.fn() },
};
const mockRazorpay = { orders: { all: jest.fn(), create: jest.fn(), fetch: jest.fn() } };
const mockReconcilePayment = jest.fn();

jest.mock("../lib/prisma", () => ({ prisma: mockPrisma }));
jest.mock("../lib/razorpay", () => ({ razorpay: mockRazorpay }));
jest.mock("../services/payment/paymentReconciliation.service", () => ({ reconcilePayment: mockReconcilePayment }));

import { paymentRouter } from "../routes/payment";
import { errorHandler } from "../middleware/errorHandler";
import { signAccessToken } from "../middleware/auth";

const app = express();
app.use("/payments/webhook", express.raw({ type: "application/json" }));
app.use(express.json());
app.use("/payments", paymentRouter);
app.use(errorHandler);

const token = signAccessToken({ userId: "user-1", role: "ADMIN", organizationId: "org-1" });
const auth = { Authorization: `Bearer ${token}` };
const invoice = { id: "invoice-1", organizationId: "org-1", status: "SENT", items: [{ price: 150, quantity: 1 }] };
const payment = {
  id: "payment-1", invoiceId: invoice.id, razorpayOrderId: "order-1", razorpayPaymentId: null,
  amount: 150, currency: "INR", status: "CREATED", createdAt: new Date(), paymentAttempts: 1,
};

describe("Payments API", () => {
  beforeEach(() => {
    jest.clearAllMocks();

    mockPrisma.user.findUnique.mockResolvedValue({
      isActive: true,
      isSuspended: false,
      organizationId: "org-1",
    });

    process.env.KEY_SECRET = "test-key-secret";
    process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
    mockPrisma.$queryRaw.mockResolvedValue([{ ok: 1 }]);
    mockRazorpay.orders.all.mockResolvedValue([]);
    mockPrisma.paymentEvent.create.mockResolvedValue({ id: "event-1" });
  });

  it("rejects unauthenticated payment API calls", async () => {
    await request(app).post("/payments/create-order").send({ invoiceId: invoice.id, amount: 150 }).expect(401);
  });

  it("gets payment subsystem health", async () => {
    const response = await request(app).get("/payments/health").set(auth).expect(200);
    expect(response.body.success).toBe(true);
  });

  it("gets immutable payment history", async () => {
    mockPrisma.payment.findFirst.mockResolvedValue({ id: payment.id });
    mockPrisma.paymentEvent.findMany.mockResolvedValue([{ id: "event-1", paymentId: payment.id, status: "CREATED" }]);
    const response = await request(app).get(`/payments/${payment.id}/history`).set(auth).expect(200);
    expect(response.body.data).toHaveLength(1);
  });

  it("creates an idempotent Razorpay order", async () => {
    mockPrisma.invoice.findFirst.mockResolvedValue(invoice);
    mockPrisma.payment.findUnique.mockResolvedValue(null);
    mockPrisma.payment.findFirst.mockResolvedValue(null);
    mockRazorpay.orders.create.mockResolvedValue({ id: payment.razorpayOrderId, amount: 15000, currency: "INR", receipt: "invoice_invoice-1", status: "created" });
    mockPrisma.payment.create.mockResolvedValue(payment);
    const response = await request(app).post("/payments/create-order").set(auth).set("Idempotency-Key", "order-key-1").send({ invoiceId: invoice.id, amount: 150 }).expect(200);
    expect(response.body.data).toMatchObject({ paymentId: payment.id, orderId: payment.razorpayOrderId });
  });

  it("rejects a reused idempotency key for another request", async () => {
    mockPrisma.invoice.findFirst.mockResolvedValue(invoice);
    mockPrisma.payment.findUnique.mockResolvedValue({ ...payment, idempotencyKey: "order-key-1" });
    await request(app).post("/payments/create-order").set(auth).set("Idempotency-Key", "order-key-1").send({ invoiceId: invoice.id, amount: 151 }).expect(409);
  });

  it("verifies a valid Razorpay payment signature", async () => {
    const paymentId = "pay-1";
    const signature = crypto.createHmac("sha256", process.env.KEY_SECRET!).update(`${payment.razorpayOrderId}|${paymentId}`).digest("hex");
    mockPrisma.payment.findFirst.mockResolvedValue(payment);
    mockPrisma.payment.update.mockResolvedValue({ ...payment, status: "PAID", razorpayPaymentId: paymentId });
    mockPrisma.invoice.update.mockResolvedValue({ ...invoice, status: "PAID" });
    await request(app).post("/payments/verify").set(auth).send({ invoiceId: invoice.id, orderId: payment.razorpayOrderId, paymentId, signature }).expect(200);
  });

  it("rejects an invalid Razorpay payment signature", async () => {
    mockPrisma.payment.findFirst.mockResolvedValue(payment);
    await request(app).post("/payments/verify").set(auth).send({ invoiceId: invoice.id, orderId: payment.razorpayOrderId, paymentId: "pay-1", signature: "wrong" }).expect(400);
    expect(mockPrisma.payment.update).not.toHaveBeenCalled();
  });

  it("gets an internal payment status", async () => {
    mockPrisma.payment.findFirst.mockResolvedValue({ ...payment, status: "PAID" });
    const response = await request(app).get(`/payments/${payment.id}/status`).set(auth).expect(200);
    expect(response.body.source).toBe("database");
  });

  it("accepts a valid signed Razorpay webhook and rejects an invalid one", async () => {
    const body = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay-1", order_id: payment.razorpayOrderId, created_at: 1, method: "card", notes: { invoiceId: invoice.id } } } } });
    const signature = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!).update(body).digest("hex");
    mockPrisma.paymentWebhookEvent.create.mockResolvedValue({ id: "webhook-1" });
    mockPrisma.payment.update.mockResolvedValue({ ...payment, status: "PAID" });
    mockPrisma.invoice.update.mockResolvedValue({ ...invoice, status: "PAID" });
    await request(app).post("/payments/webhook").set("Content-Type", "application/json").set("X-Razorpay-Signature", signature).set("X-Razorpay-Event-Id", "webhook-1").send(body).expect(200);
    await request(app).post("/payments/webhook").set("Content-Type", "application/json").set("X-Razorpay-Signature", "wrong").send(body).expect(401);
  });

  it("gets a payment status by Razorpay order ID", async () => {
    mockPrisma.payment.findFirst.mockResolvedValue(payment);
    mockPrisma.payment.update.mockResolvedValue({ ...payment, lastCheckedAt: new Date() });
    await request(app).get(`/payments/status/${payment.razorpayOrderId}`).set(auth).expect(200);
  });

  it("reconciles an organization invoice", async () => {
    mockPrisma.invoice.findFirst.mockResolvedValue(invoice);
    mockReconcilePayment.mockResolvedValue({ status: "PAID" });
    await request(app).post(`/payments/reconcile/${invoice.id}`).set(auth).expect(200);
  });

  it("returns payment analytics", async () => {
    mockPrisma.payment.count.mockResolvedValue(0);
    mockPrisma.payment.aggregate.mockResolvedValue({ _sum: { paymentAttempts: 0 } });
    mockPrisma.payment.groupBy.mockResolvedValue([]);
    mockPrisma.payment.findMany.mockResolvedValue([]);
    await request(app).get("/payments/analytics").set(auth).expect(200);
  });

  it("reuses an active payment when retrying", async () => {
    mockPrisma.invoice.findFirst.mockResolvedValue(invoice);
    mockPrisma.payment.findFirst.mockResolvedValue(payment);
    await request(app).post(`/payments/retry/${invoice.id}`).set(auth).expect(200);
  });

  it("returns the payment dashboard", async () => {
    mockPrisma.payment.findMany.mockResolvedValue([]);
    await request(app).get("/payments/dashboard").set(auth).expect(200);
  });

  it("exports payments as CSV", async () => {
    mockPrisma.payment.findMany.mockResolvedValue([]);
    const response = await request(app).get("/payments/export").set(auth).expect(200);
    expect(response.headers["content-type"]).toContain("text/csv");
  });

  it("lists payments and retrieves one payment", async () => {
    mockPrisma.payment.findMany.mockResolvedValue([{ ...payment, invoice: { id: invoice.id, clientName: "Client" } }]);
    await request(app).get("/payments").set(auth).expect(200);
    mockPrisma.payment.findFirst.mockResolvedValue({ ...payment, invoice: { ...invoice, items: [] }, events: [] });
    await request(app).get(`/payments/${payment.id}`).set(auth).expect(200);
  });
});
