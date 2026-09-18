-- CreateTable DealForecastSnapshot
CREATE TABLE "DealForecastSnapshot" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "reportingCurrency" TEXT NOT NULL DEFAULT 'USD',
    "commitAmount" DOUBLE PRECISION NOT NULL,
    "commitCount" INTEGER NOT NULL,
    "bestCaseAmount" DOUBLE PRECISION NOT NULL,
    "bestCaseCount" INTEGER NOT NULL,
    "pipelineAmount" DOUBLE PRECISION NOT NULL,
    "pipelineCount" INTEGER NOT NULL,
    "totalDealsCount" INTEGER NOT NULL,
    "totalConvertedAmount" DOUBLE PRECISION NOT NULL,
    "exchangeRates" JSONB NOT NULL,
    "ratesTimestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "categoryBreakdown" JSONB NOT NULL,
    "rulesVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "snapshotTimestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealForecastSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable OrganizationExchangeRate
CREATE TABLE "OrganizationExchangeRate" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sourceCurrency" TEXT NOT NULL,
    "targetCurrency" TEXT NOT NULL,
    "rate" DOUBLE PRECISION NOT NULL,
    "effectiveDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrganizationExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex DealForecastSnapshot
CREATE INDEX "DealForecastSnapshot_organizationId_idx" ON "DealForecastSnapshot"("organizationId");
CREATE INDEX "DealForecastSnapshot_organizationId_snapshotTimestamp_idx" ON "DealForecastSnapshot"("organizationId", "snapshotTimestamp");

-- CreateIndex OrganizationExchangeRate
CREATE UNIQUE INDEX "OrganizationExchangeRate_organizationId_sourceCurrency_targe_key" ON "OrganizationExchangeRate"("organizationId", "sourceCurrency", "targetCurrency");
CREATE INDEX "OrganizationExchangeRate_organizationId_idx" ON "OrganizationExchangeRate"("organizationId");

-- AddForeignKey DealForecastSnapshot
ALTER TABLE "DealForecastSnapshot" ADD CONSTRAINT "DealForecastSnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey OrganizationExchangeRate
ALTER TABLE "OrganizationExchangeRate" ADD CONSTRAINT "OrganizationExchangeRate_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

