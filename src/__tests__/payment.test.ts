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

  it("rejects payment order creation when amount exceeds invoice balance", async () => {
    mockPrisma.invoice.findFirst.mockResolvedValue({
      ...invoice,
      totalAmount: 100,
      payments: [],
    });
    const res = await request(app)
      .post("/payments/create-order")
      .set(auth)
      .send({ invoiceId: invoice.id, amount: 101 })
      .expect(400);
    expect(res.body.message).toContain("exceeds outstanding balance");
  });

  it("processes a refund request via POST /payments/refund", async () => {
    const paidPayment = {
      ...payment,
      status: "PAID",
      amount: 150,
      invoice: { ...invoice, totalAmount: 150, paidAmount: 150, balanceDue: 0, status: "PAID" },
    };
    mockPrisma.payment.findUnique.mockResolvedValue(paidPayment);
    mockPrisma.payment.findFirst.mockResolvedValue(paidPayment);
    mockPrisma.payment.update.mockResolvedValue({ ...payment, status: "REFUNDED" });
    mockPrisma.payment.findMany.mockResolvedValue([]);
    mockPrisma.invoice.update.mockResolvedValue({ ...invoice, status: "SENT", paidAmount: 0, balanceDue: 150 });

    const res = await request(app)
      .post("/payments/refund")
      .set(auth)
      .send({ paymentId: payment.id, amount: 150, reason: "Customer return" })
      .expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.message).toBe("Refund processed successfully.");
  });

  it("rejects a refund request exceeding payment amount", async () => {
    const paidPayment = {
      ...payment,
      status: "PAID",
      amount: 150,
      invoice: { ...invoice, totalAmount: 150, paidAmount: 150, balanceDue: 0, status: "PAID" },
    };
    mockPrisma.payment.findUnique.mockResolvedValue(paidPayment);
    mockPrisma.payment.findFirst.mockResolvedValue(paidPayment);
    const res = await request(app)
      .post("/payments/refund")
      .set(auth)
      .send({ paymentId: payment.id, amount: 151 })
      .expect(400);
    expect(res.body.message).toContain("cannot exceed the refundable payment amount");
  });

  it("lists payments and retrieves one payment", async () => {
    mockPrisma.payment.findMany.mockResolvedValue([{ ...payment, invoice: { id: invoice.id, clientName: "Client" } }]);
    await request(app).get("/payments").set(auth).expect(200);
    mockPrisma.payment.findFirst.mockResolvedValue({ ...payment, invoice: { ...invoice, items: [] }, events: [] });
    await request(app).get(`/payments/${payment.id}`).set(auth).expect(200);
  });

  it("handles refund.created followed by refund.processed webhook events idempotently", async () => {
    const paidPayment = {
      ...payment,
      id: "pay-ref-test",
      razorpayPaymentId: "pay_rzp_123",
      status: "PAID",
      amount: 100,
      invoice: { ...invoice, totalAmount: 100, paidAmount: 100, balanceDue: 0, status: "PAID" },
    };
    mockPrisma.payment.findFirst.mockResolvedValue(paidPayment);
    mockPrisma.payment.findUnique.mockResolvedValue(paidPayment);
    mockPrisma.payment.findMany.mockResolvedValue([paidPayment]);
    mockPrisma.payment.update.mockResolvedValue({ ...paidPayment, status: "REFUNDED" });
    mockPrisma.invoice.update.mockResolvedValue({ ...invoice, status: "SENT", paidAmount: 0, balanceDue: 100 });
    mockPrisma.paymentEvent.findMany.mockResolvedValue([]);
    mockPrisma.paymentWebhookEvent.create.mockResolvedValue({ id: "whe-1" });
    mockPrisma.paymentWebhookEvent.update.mockResolvedValue({ id: "whe-1" });

    const refundBody1 = JSON.stringify({
      event: "refund.created",
      payload: {
        refund: {
          entity: {
            id: "rfnd_test_wh_123",
            payment_id: "pay_rzp_123",
            amount: 10000,
            notes: { reason: "Customer requested return" },
          },
        },
      },
    });
    const sig1 = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!).update(refundBody1).digest("hex");

    const res1 = await request(app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Signature", sig1)
      .set("X-Razorpay-Event-Id", "evt-wh-ref-1")
      .send(refundBody1)
      .expect(200);
    expect(res1.body.success).toBe(true);

    // Duplicate event: refund.processed with the same refund entity ID
    mockPrisma.paymentEvent.findMany.mockResolvedValue([
      {
        id: "evt-prior-1",
        paymentId: "pay-ref-test",
        metadata: { refundId: "rfnd_test_wh_123", refundAmount: 100 },
      },
    ]);

    const refundBody2 = JSON.stringify({
      event: "refund.processed",
      payload: {
        refund: {
          entity: {
            id: "rfnd_test_wh_123",
            payment_id: "pay_rzp_123",
            amount: 10000,
            notes: { reason: "Customer requested return" },
          },
        },
      },
    });
    const sig2 = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!).update(refundBody2).digest("hex");

    const res2 = await request(app)
      .post("/payments/webhook")
      .set("Content-Type", "application/json")
      .set("X-Razorpay-Signature", sig2)
      .set("X-Razorpay-Event-Id", "evt-wh-ref-2")
      .send(refundBody2)
      .expect(200);
    expect(res2.body.success).toBe(true);
  });

  it("handles POST /payments/refund with duplicate refundId idempotently", async () => {
    const paidPayment = {
      ...payment,
      id: "pay-api-idemp",
      status: "PAID",
      amount: 200,
      invoice: { ...invoice, totalAmount: 200, paidAmount: 200, balanceDue: 0, status: "PAID" },
    };
    mockPrisma.payment.findUnique.mockResolvedValue(paidPayment);
    mockPrisma.payment.findFirst.mockResolvedValue(paidPayment);
    mockPrisma.payment.update.mockResolvedValue({ ...paidPayment, status: "PAID" });
    mockPrisma.payment.findMany.mockResolvedValue([paidPayment]);
    mockPrisma.paymentEvent.findMany.mockResolvedValue([]);
    mockPrisma.invoice.update.mockResolvedValue({ ...invoice, status: "PARTIALLY_PAID", paidAmount: 100, balanceDue: 100 });

    // Call 1: First refund
    const res1 = await request(app)
      .post("/payments/refund")
      .set(auth)
      .send({ paymentId: paidPayment.id, amount: 100, refundId: "rfnd_custom_idemp_key" })
      .expect(200);
    expect(res1.body.success).toBe(true);
    expect(res1.body.message).toBe("Refund processed successfully.");
    expect(res1.body.data.alreadyProcessed).toBe(false);

    // Call 2: Duplicate call with the same refundId
    mockPrisma.paymentEvent.findMany.mockResolvedValue([
      {
        id: "evt-prior-idemp",
        paymentId: paidPayment.id,
        metadata: { refundId: "rfnd_custom_idemp_key", refundAmount: 100, cumulativeRefundedAmount: 100, remainingRefundableAmount: 100 },
      },
    ]);

    const res2 = await request(app)
      .post("/payments/refund")
      .set(auth)
      .send({ paymentId: paidPayment.id, amount: 100, refundId: "rfnd_custom_idemp_key" })
      .expect(200);
    expect(res2.body.success).toBe(true);
    expect(res2.body.message).toBe("Refund already processed.");
    expect(res2.body.data.alreadyProcessed).toBe(true);
  });
});
