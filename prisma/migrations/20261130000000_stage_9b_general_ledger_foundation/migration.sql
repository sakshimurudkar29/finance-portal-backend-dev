-- Stage 9B: General Ledger Foundation (Chart of Accounts, Fiscal Year, Accounting Period, GL Settings)
-- Migration: 20261130000000_stage_9b_general_ledger_foundation

-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "NormalBalance" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "AccountingPeriodStatus" AS ENUM ('OPEN', 'CLOSED', 'LOCKED');

-- CreateEnum
CREATE TYPE "RevenueRecognitionPolicy" AS ENUM ('RECOGNIZE_ON_INVOICE', 'RECOGNIZE_ON_FULFILLMENT', 'PROGRESSIVE_PERCENTAGE');

-- CreateTable: Account
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountType" "AccountType" NOT NULL,
    "accountSubType" TEXT NOT NULL,
    "parentAccountId" TEXT,
    "normalBalance" "NormalBalance" NOT NULL,
    "description" TEXT,
    "isSystemAccount" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable: FiscalYear
CREATE TABLE "FiscalYear" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalYear_pkey" PRIMARY KEY ("id")
);

-- CreateTable: AccountingPeriod
CREATE TABLE "AccountingPeriod" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fiscalYearId" TEXT NOT NULL,
    "periodNumber" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "status" "AccountingPeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "lockedAt" TIMESTAMP(3),
    "lockedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccountingPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable: GeneralLedgerSetting
CREATE TABLE "GeneralLedgerSetting" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "baseCurrency" TEXT NOT NULL DEFAULT 'INR',
    "fiscalYearStartMonth" INTEGER NOT NULL DEFAULT 4,
    "revenueRecognitionPolicy" "RevenueRecognitionPolicy" NOT NULL DEFAULT 'RECOGNIZE_ON_INVOICE',
    "gstOnAdvancesEnabled" BOOLEAN NOT NULL DEFAULT false,
    "autoPostInvoices" BOOLEAN NOT NULL DEFAULT true,
    "autoPostPayments" BOOLEAN NOT NULL DEFAULT true,
    "autoPostExpenses" BOOLEAN NOT NULL DEFAULT true,
    "requireMakerChecker" BOOLEAN NOT NULL DEFAULT false,
    "makerCheckerThreshold" DECIMAL(15,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "GeneralLedgerSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: Account Indexes & Composite Keys
CREATE INDEX "Account_organizationId_accountType_idx" ON "Account"("organizationId", "accountType");
CREATE INDEX "Account_organizationId_isActive_idx" ON "Account"("organizationId", "isActive");
CREATE INDEX "Account_parentAccountId_idx" ON "Account"("parentAccountId");
CREATE UNIQUE INDEX "Account_organizationId_id_key" ON "Account"("organizationId", "id");
CREATE UNIQUE INDEX "Account_organizationId_accountCode_key" ON "Account"("organizationId", "accountCode");

-- CreateIndex: FiscalYear Indexes & Composite Keys
CREATE INDEX "FiscalYear_organizationId_startDate_endDate_idx" ON "FiscalYear"("organizationId", "startDate", "endDate");
CREATE UNIQUE INDEX "FiscalYear_organizationId_id_key" ON "FiscalYear"("organizationId", "id");
CREATE UNIQUE INDEX "FiscalYear_organizationId_name_key" ON "FiscalYear"("organizationId", "name");

-- CreateIndex: AccountingPeriod Indexes & Composite Keys
CREATE INDEX "AccountingPeriod_organizationId_status_idx" ON "AccountingPeriod"("organizationId", "status");
CREATE INDEX "AccountingPeriod_organizationId_startDate_endDate_idx" ON "AccountingPeriod"("organizationId", "startDate", "endDate");
CREATE UNIQUE INDEX "AccountingPeriod_organizationId_id_key" ON "AccountingPeriod"("organizationId", "id");
CREATE UNIQUE INDEX "AccountingPeriod_organizationId_fiscalYearId_periodNumber_key" ON "AccountingPeriod"("organizationId", "fiscalYearId", "periodNumber");

-- CreateIndex: GeneralLedgerSetting Unique Key
CREATE UNIQUE INDEX "GeneralLedgerSetting_organizationId_key" ON "GeneralLedgerSetting"("organizationId");

-- AddForeignKey: Account
ALTER TABLE "Account" ADD CONSTRAINT "Account_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Account" ADD CONSTRAINT "Account_organizationId_parentAccountId_fkey" FOREIGN KEY ("organizationId", "parentAccountId") REFERENCES "Account"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: FiscalYear
ALTER TABLE "FiscalYear" ADD CONSTRAINT "FiscalYear_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey: AccountingPeriod
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_organizationId_fiscalYearId_fkey" FOREIGN KEY ("organizationId", "fiscalYearId") REFERENCES "FiscalYear"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AccountingPeriod" ADD CONSTRAINT "AccountingPeriod_lockedById_fkey" FOREIGN KEY ("lockedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey: GeneralLedgerSetting
ALTER TABLE "GeneralLedgerSetting" ADD CONSTRAINT "GeneralLedgerSetting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
