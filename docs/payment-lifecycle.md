# Payment lifecycle

`CREATED` orders may become `PENDING`, `PAID`, `FAILED`, or `EXPIRED`. `PENDING` may be authorized, paid, failed, or expired. Reconciliation may recover an `EXPIRED` payment to `PAID`; a paid payment may only transition to `REFUNDED`.

Every accepted transition appends a `PaymentEvent`; events are never updated or deleted. A retry creates a new payment order rather than reopening a failed or paid payment.

The recovery job runs at `PAYMENT_RECONCILIATION_INTERVAL_MINUTES`, expires stale created orders, reconciles outstanding orders with Razorpay, and logs pending-payment alerts. Use `GET /payments/:paymentId/history` for support investigations and `GET /payments/health` for dependencies.

Clients should send a unique `Idempotency-Key` on every create-order request. Reusing a key for a different invoice or amount is rejected.
