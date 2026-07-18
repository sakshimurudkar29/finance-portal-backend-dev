-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "lastCheckedAt" TIMESTAMP(3),
ADD COLUMN     "paymentAttempts" INTEGER NOT NULL DEFAULT 1;
