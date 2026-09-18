-- CreateTable DealWinProbabilitySnapshot
CREATE TABLE "DealWinProbabilitySnapshot" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "probability" DOUBLE PRECISION NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "modelVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "predictionTimestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "evidenceTimestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "features" JSONB NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealWinProbabilitySnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable DealPredictionEvaluation
CREATE TABLE "DealPredictionEvaluation" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "modelVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "evaluatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sampleSize" INTEGER NOT NULL,
    "actualWinRate" DOUBLE PRECISION NOT NULL,
    "predictedWinRate" DOUBLE PRECISION NOT NULL,
    "brierScore" DOUBLE PRECISION NOT NULL,
    "calibrationError" DOUBLE PRECISION NOT NULL,
    "metrics" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DealPredictionEvaluation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex DealWinProbabilitySnapshot
CREATE INDEX "DealWinProbabilitySnapshot_dealId_idx" ON "DealWinProbabilitySnapshot"("dealId");
CREATE INDEX "DealWinProbabilitySnapshot_organizationId_idx" ON "DealWinProbabilitySnapshot"("organizationId");
CREATE INDEX "DealWinProbabilitySnapshot_dealId_predictionTimestamp_idx" ON "DealWinProbabilitySnapshot"("dealId", "predictionTimestamp");
CREATE INDEX "DealWinProbabilitySnapshot_organizationId_predictionTimestamp_idx" ON "DealWinProbabilitySnapshot"("organizationId", "predictionTimestamp");

-- CreateIndex DealPredictionEvaluation
CREATE INDEX "DealPredictionEvaluation_organizationId_idx" ON "DealPredictionEvaluation"("organizationId");
CREATE INDEX "DealPredictionEvaluation_organizationId_modelVersion_idx" ON "DealPredictionEvaluation"("organizationId", "modelVersion");
CREATE INDEX "DealPredictionEvaluation_organizationId_evaluatedAt_idx" ON "DealPredictionEvaluation"("organizationId", "evaluatedAt");

-- AddForeignKey DealWinProbabilitySnapshot
ALTER TABLE "DealWinProbabilitySnapshot" ADD CONSTRAINT "DealWinProbabilitySnapshot_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealWinProbabilitySnapshot" ADD CONSTRAINT "DealWinProbabilitySnapshot_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey DealPredictionEvaluation
ALTER TABLE "DealPredictionEvaluation" ADD CONSTRAINT "DealPredictionEvaluation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

