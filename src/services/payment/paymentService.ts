export function createMockOrder(
  invoiceId: string,
  amount: number
) {
  return {
    orderId: `order_mock_${Date.now()}`,
    invoiceId,
    amount,
    currency: "INR",
    receipt: `receipt_${Date.now()}`,
    status: "created",
    createdAt: new Date().toISOString(),
  };
}

export function verifyMockPayment(
  orderId: string,
  paymentId: string,
  signature: string
) {
  return {
    verified: true,
    orderId,
    paymentId,
    signature,
    status: "PAID",
    verifiedAt: new Date().toISOString(),
  };
}