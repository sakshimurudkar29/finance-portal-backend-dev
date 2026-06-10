-- CreateEnum
CREATE TYPE "FinanceExpenseCategory" AS ENUM (
  'TRAVEL',
  'OFFICE',
  'MARKETING',
  'SALARY',
  'OTHER'
);

-- CreateEnum
CREATE TYPE "FinanceExpenseStatus" AS ENUM (
  'PENDING',
  'APPROVED',
  'REIMBURSED'
);

-- CreateTable
CREATE TABLE "FinanceExpense" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "submittedById" TEXT NOT NULL,
    "category" "FinanceExpenseCategory" NOT NULL,
    "status" "FinanceExpenseStatus" NOT NULL DEFAULT 'PENDING',
    "amount" DOUBLE PRECISION NOT NULL,
    "description" TEXT,
    "expenseDate" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FinanceExpense_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinanceExpense_organizationId_idx"
ON "FinanceExpense"("organizationId");

-- CreateIndex
CREATE INDEX "FinanceExpense_submittedById_idx"
ON "FinanceExpense"("submittedById");

-- CreateIndex
CREATE INDEX "FinanceExpense_status_idx"
ON "FinanceExpense"("status");

-- AddForeignKey
ALTER TABLE "FinanceExpense"
ADD CONSTRAINT "FinanceExpense_organizationId_fkey"
FOREIGN KEY ("organizationId")
REFERENCES "Organization"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceExpense"
ADD CONSTRAINT "FinanceExpense_submittedById_fkey"
FOREIGN KEY ("submittedById")
REFERENCES "User"("id")
ON DELETE CASCADE
ON UPDATE CASCADE;