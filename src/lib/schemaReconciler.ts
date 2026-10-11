import { prisma } from "./prisma";
import { logger } from "../shared/logger";

const RECONCILIATION_STATEMENTS: string[] = [
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "industry" TEXT;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "companySize" TEXT;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "jobTitle" TEXT;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "leadScore" DOUBLE PRECISION;`,
  `ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "customFields" JSONB;`,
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

