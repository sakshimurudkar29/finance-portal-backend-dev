-- Durable outbox, retry/DLQ state, and lead attributes used by configurable ICP scoring.
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "industry" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "companySize" TEXT;
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "jobTitle" TEXT;

ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "icpCriteria" JSONB;
ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "engagementWeights" JSONB;
ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "cadenceLambdas" JSONB;

CREATE TYPE "LeadSignalEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'DEAD_LETTER');

CREATE TABLE "LeadSignalEvent" (
  "id" TEXT NOT NULL,
  "signalId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" "LeadSignalEventStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadSignalEvent_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LeadSignalDeadLetter" (
  "id" TEXT NOT NULL,
  "eventId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "attempts" INTEGER NOT NULL,
  "lastError" TEXT NOT NULL,
  "failedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeadSignalDeadLetter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LeadSignalEvent_idempotencyKey_key" ON "LeadSignalEvent"("idempotencyKey");
CREATE UNIQUE INDEX "LeadSignalEvent_signalId_eventType_key" ON "LeadSignalEvent"("signalId", "eventType");
CREATE INDEX "LeadSignalEvent_status_availableAt_idx" ON "LeadSignalEvent"("status", "availableAt");
CREATE UNIQUE INDEX "LeadSignalDeadLetter_eventId_key" ON "LeadSignalDeadLetter"("eventId");
CREATE INDEX "LeadSignalDeadLetter_failedAt_idx" ON "LeadSignalDeadLetter"("failedAt");

ALTER TABLE "LeadSignalEvent" ADD CONSTRAINT "LeadSignalEvent_signalId_fkey" FOREIGN KEY ("signalId") REFERENCES "LeadSignal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LeadSignalDeadLetter" ADD CONSTRAINT "LeadSignalDeadLetter_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "LeadSignalEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
