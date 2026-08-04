-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'DatasetStatus') THEN
    CREATE TYPE "DatasetStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');
  END IF;
END
$$;

-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'AnalysisType') THEN
    CREATE TYPE "AnalysisType" AS ENUM ('KPI', 'ANOMALY', 'RECOMMENDATION', 'FORECAST', 'CORRELATION', 'EXECUTIVE_SUMMARY');
  END IF;
END
$$;

-- DropIndex
DROP INDEX "Company_organizationId_city_idx";

-- DropIndex
DROP INDEX "Company_organizationId_gstNumber_idx";

-- DropIndex
DROP INDEX "Lead_organizationId_phone_key";

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "action" TEXT,
ADD COLUMN     "actorAvatar" TEXT,
ADD COLUMN     "actorId" TEXT,
ADD COLUMN     "actorName" TEXT,
ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "category" TEXT,
ADD COLUMN     "dedupKey" TEXT,
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "groupKey" TEXT;

-- CreateTable
CREATE TABLE "AnalysisSession" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT,
    "filename" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "status" "DatasetStatus" NOT NULL DEFAULT 'PROCESSING',
    "progressState" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalysisSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Dataset" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "columnCount" INTEGER NOT NULL,
    "numericCols" INTEGER NOT NULL DEFAULT 0,
    "categoricalCols" INTEGER NOT NULL DEFAULT 0,
    "dateCols" INTEGER NOT NULL DEFAULT 0,
    "textCols" INTEGER NOT NULL DEFAULT 0,
    "missingValues" INTEGER NOT NULL DEFAULT 0,
    "duplicates" INTEGER NOT NULL DEFAULT 0,
    "outliers" INTEGER NOT NULL DEFAULT 0,
    "invalidRecords" INTEGER NOT NULL DEFAULT 0,
    "qualityScore" DOUBLE PRECISION NOT NULL DEFAULT 100.0,
    "classification" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Dataset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatasetColumn" (
    "id" TEXT NOT NULL,
    "datasetId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "min" DOUBLE PRECISION,
    "max" DOUBLE PRECISION,
    "average" DOUBLE PRECISION,
    "median" DOUBLE PRECISION,
    "stdDeviation" DOUBLE PRECISION,
    "nullCount" INTEGER NOT NULL DEFAULT 0,
    "distinctCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DatasetColumn_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GeneratedInsight" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "type" "AnalysisType" NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "value" TEXT,
    "impact" TEXT,
    "confidence" DOUBLE PRECISION,
    "priority" INTEGER,
    "expectedOutcome" TEXT,
    "action" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GeneratedInsight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChartDefinition" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "chartType" TEXT NOT NULL,
    "xAxis" TEXT,
    "yAxis" TEXT,
    "aggregation" TEXT,
    "data" JSONB NOT NULL,
    "rank" INTEGER NOT NULL DEFAULT 999,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChartDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ForecastResult" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "metricName" TEXT NOT NULL,
    "horizonDays" INTEGER NOT NULL,
    "forecastData" JSONB NOT NULL,
    "trendDirection" TEXT,
    "explanation" TEXT,
    "confidence" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ForecastResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatasetChatSession" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DatasetChatSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DatasetChatMessage" (
    "id" TEXT NOT NULL,
    "chatSessionId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DatasetChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnalysisSession_organizationId_idx" ON "AnalysisSession"("organizationId");

-- CreateIndex
CREATE INDEX "AnalysisSession_userId_idx" ON "AnalysisSession"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Dataset_sessionId_key" ON "Dataset"("sessionId");

-- CreateIndex
CREATE INDEX "Dataset_sessionId_idx" ON "Dataset"("sessionId");

-- CreateIndex
CREATE INDEX "DatasetColumn_datasetId_idx" ON "DatasetColumn"("datasetId");

-- CreateIndex
CREATE INDEX "GeneratedInsight_sessionId_idx" ON "GeneratedInsight"("sessionId");

-- CreateIndex
CREATE INDEX "GeneratedInsight_type_idx" ON "GeneratedInsight"("type");

-- CreateIndex
CREATE INDEX "ChartDefinition_sessionId_idx" ON "ChartDefinition"("sessionId");

-- CreateIndex
CREATE INDEX "ForecastResult_sessionId_idx" ON "ForecastResult"("sessionId");

-- CreateIndex
CREATE INDEX "DatasetChatSession_sessionId_idx" ON "DatasetChatSession"("sessionId");

-- CreateIndex
CREATE INDEX "DatasetChatSession_userId_idx" ON "DatasetChatSession"("userId");

-- CreateIndex
CREATE INDEX "DatasetChatMessage_chatSessionId_idx" ON "DatasetChatMessage"("chatSessionId");

-- CreateIndex
CREATE INDEX "Notification_dedupKey_idx" ON "Notification"("dedupKey");

-- CreateIndex
CREATE INDEX "Notification_groupKey_idx" ON "Notification"("groupKey");

-- CreateIndex
CREATE INDEX "Notification_category_idx" ON "Notification"("category");

-- CreateIndex
CREATE INDEX "Notification_archivedAt_idx" ON "Notification"("archivedAt");

-- AddForeignKey
ALTER TABLE "AnalysisSession" ADD CONSTRAINT "AnalysisSession_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisSession" ADD CONSTRAINT "AnalysisSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Dataset" ADD CONSTRAINT "Dataset_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AnalysisSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DatasetColumn" ADD CONSTRAINT "DatasetColumn_datasetId_fkey" FOREIGN KEY ("datasetId") REFERENCES "Dataset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedInsight" ADD CONSTRAINT "GeneratedInsight_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AnalysisSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChartDefinition" ADD CONSTRAINT "ChartDefinition_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AnalysisSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ForecastResult" ADD CONSTRAINT "ForecastResult_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AnalysisSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DatasetChatSession" ADD CONSTRAINT "DatasetChatSession_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AnalysisSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DatasetChatMessage" ADD CONSTRAINT "DatasetChatMessage_chatSessionId_fkey" FOREIGN KEY ("chatSessionId") REFERENCES "DatasetChatSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;
