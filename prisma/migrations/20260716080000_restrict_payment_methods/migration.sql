-- Preserve existing payment rows while reducing stored methods to Razorpay and card.
CREATE TYPE "PaymentMethod_new" AS ENUM ('RAZORPAY', 'CARD');

ALTER TABLE "Payment" ALTER COLUMN "method" DROP DEFAULT;

ALTER TABLE "Payment"
  ALTER COLUMN "method" TYPE "PaymentMethod_new"
  USING (
    CASE
      WHEN "method"::text = 'CARD' THEN 'CARD'::"PaymentMethod_new"
      ELSE 'RAZORPAY'::"PaymentMethod_new"
    END
  );

DROP TYPE "PaymentMethod";
ALTER TYPE "PaymentMethod_new" RENAME TO "PaymentMethod";

ALTER TABLE "Payment"
  ALTER COLUMN "method" SET DEFAULT 'RAZORPAY';
