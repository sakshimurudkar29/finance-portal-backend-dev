import { prisma } from "./prisma";
import { logger } from "../shared/logger";

const RECONCILIATION_STATEMENTS: string[] = [
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "industry" TEXT;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "companySize" TEXT;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "jobTitle" TEXT;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "leadScore" DOUBLE PRECISION;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "customFields" JSONB;`,
  `ALTER TYPE "LeadSignalSource" ADD VALUE IF NOT EXISTS 'WHATSAPP';`,
  `ALTER TYPE "LeadSignalSource" ADD VALUE IF NOT EXISTS 'CALL';`,
  `ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "icpCriteria" JSONB;`,
  `ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "engagementWeights" JSONB;`,
  `ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "cadenceLambdas" JSONB;`,
  `ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "cadenceThresholds" JSONB;`,
  `ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "riskRules" JSONB;`,
  `ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "priorityThresholds" JSONB;`,
  `ALTER TABLE "OrgScoringConfig" ADD COLUMN IF NOT EXISTS "aiConfidenceThreshold" DOUBLE PRECISION DEFAULT 0.7;`,
  `ALTER TABLE "LeadScoreSnapshot" ADD COLUMN IF NOT EXISTS "rawScore" DOUBLE PRECISION;`,
  `ALTER TABLE "LeadScoreSnapshot" ADD COLUMN IF NOT EXISTS "calibratedScore" DOUBLE PRECISION;`,
  `ALTER TABLE "LeadScoreSnapshot" ADD COLUMN IF NOT EXISTS "calibrationMetadata" JSONB;`,
  `ALTER TABLE "LeadScoreSnapshot" ADD COLUMN IF NOT EXISTS "maxScore" DOUBLE PRECISION;`,
  `DO $$ BEGIN
    CREATE TYPE "MeetingIntelligenceStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  `DO $$ BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'MeetingIntelligence'
    ) THEN
      ALTER TABLE "MeetingIntelligence" ALTER COLUMN "transcript" DROP NOT NULL;
      ALTER TABLE "MeetingIntelligence" ALTER COLUMN "meetingId" DROP NOT NULL;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "activityId" TEXT;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "dealId" TEXT;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "customerId" TEXT;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "contactId" TEXT;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "summary" TEXT;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "actionItems" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "commitments" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "objections" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "requirements" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "importantTopics" TEXT[] DEFAULT ARRAY[]::TEXT[];
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "risks" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "participants" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "modelMetadata" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "errorMessage" TEXT;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "processedAt" TIMESTAMP(3);
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "prepBrief" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "keyPoints" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "decisions" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "suggestedActions" JSONB;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "tokensUsed" INTEGER;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "modelName" TEXT;
      ALTER TABLE "MeetingIntelligence" ADD COLUMN IF NOT EXISTS "lastError" TEXT;

      IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'MeetingIntelligence'
          AND column_name = 'status'
          AND data_type = 'text'
      ) THEN
        ALTER TABLE "MeetingIntelligence" ALTER COLUMN "status" DROP DEFAULT;
        ALTER TABLE "MeetingIntelligence"
          ALTER COLUMN "status" TYPE "MeetingIntelligenceStatus"
          USING (
            CASE
              WHEN "status" IN ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED')
              THEN "status"::"MeetingIntelligenceStatus"
              ELSE 'PENDING'::"MeetingIntelligenceStatus"
            END
          );
        ALTER TABLE "MeetingIntelligence" ALTER COLUMN "status" SET DEFAULT 'PENDING'::"MeetingIntelligenceStatus";
      END IF;
    END IF;
  END $$;`,
  // Temporarily disabled: WhatsAppWebSession schema reconciliation statements
  // `CREATE TABLE IF NOT EXISTS "WhatsAppWebSession" (
  //   "id" TEXT NOT NULL,
  //   "organizationId" TEXT NOT NULL,
  //   "status" TEXT NOT NULL DEFAULT 'DISCONNECTED',
  //   "phoneNumber" TEXT,
  //   "displayName" TEXT,
  //   "deviceJid" TEXT,
  //   "qrCode" TEXT,
  //   "qrExpiresAt" TIMESTAMP(3),
  //   "encryptedCredentials" TEXT,
  //   "reconnectAttempts" INTEGER NOT NULL DEFAULT 0,
  //   "lastConnectedAt" TIMESTAMP(3),
  //   "lastDisconnectedAt" TIMESTAMP(3),
  //   "lastSyncedAt" TIMESTAMP(3),
  //   "lastError" TEXT,
  //   "metadata" JSONB,
  //   "createdById" TEXT,
  //   "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  //   "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  //   CONSTRAINT "WhatsAppWebSession_pkey" PRIMARY KEY ("id")
  // );`,
  // `CREATE UNIQUE INDEX IF NOT EXISTS "WhatsAppWebSession_organizationId_key" ON "WhatsAppWebSession"("organizationId");`,
  // `CREATE INDEX IF NOT EXISTS "WhatsAppWebSession_organizationId_status_idx" ON "WhatsAppWebSession"("organizationId", "status");`,
];

let reconciliationPromise: Promise<void> | null = null;

export function ensureSchemaReconciled(): Promise<void> {
  if (reconciliationPromise) {
    return reconciliationPromise;
  }

  reconciliationPromise = (async () => {
    for (const sql of RECONCILIATION_STATEMENTS) {
      try {
        await prisma.$executeRawUnsafe(sql);
      } catch (err) {
        logger.warn({ err }, "Non-fatal schema reconciliation statement warning");
      }
    }
    logger.info("Database schema reconciliation check completed");
  })();

  return reconciliationPromise;
}

