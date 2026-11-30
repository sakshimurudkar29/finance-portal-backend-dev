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
  `DO $$ BEGIN
    CREATE TYPE "QuoteStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'SENT', 'VIEWED', 'SIGNED', 'DECLINED', 'EXPIRED');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  `DO $$ BEGIN
    CREATE TYPE "ESignEnvelopeStatus" AS ENUM ('SENT', 'DELIVERED', 'SIGNED', 'DECLINED', 'VOIDED', 'EXPIRED');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  `CREATE TABLE IF NOT EXISTS "Quote" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "dealId" TEXT,
    "contactId" TEXT,
    "quoteNumber" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" "QuoteStatus" NOT NULL DEFAULT 'DRAFT',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "subtotal" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "discountPercentage" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "taxAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "totalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "termsAndConditions" TEXT,
    "validUntil" TIMESTAMP(3),
    "requiresApproval" BOOLEAN NOT NULL DEFAULT false,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "templateId" TEXT,
    "documentId" TEXT,
    "documentUrl" TEXT,
    "documentStorageKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Quote_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "QuoteItem" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "productId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "quantity" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "unitPrice" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "totalPrice" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuoteItem_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE TABLE IF NOT EXISTS "QuoteESignEnvelope" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "externalEnvelopeId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'INTERNAL_ESIGN',
    "status" "ESignEnvelopeStatus" NOT NULL DEFAULT 'SENT',
    "signers" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "webhookEvents" JSONB,
    "lastWebhookEventId" TEXT,
    "signedDocumentUrl" TEXT,
    "signedDocumentStorageKey" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "QuoteESignEnvelope_pkey" PRIMARY KEY ("id")
  );`,
  `CREATE INDEX IF NOT EXISTS "Quote_organizationId_idx" ON "Quote"("organizationId");`,
  `CREATE INDEX IF NOT EXISTS "Quote_dealId_idx" ON "Quote"("dealId");`,
  `CREATE INDEX IF NOT EXISTS "Quote_status_idx" ON "Quote"("status");`,
  `CREATE INDEX IF NOT EXISTS "QuoteItem_quoteId_idx" ON "QuoteItem"("quoteId");`,
  `CREATE INDEX IF NOT EXISTS "QuoteESignEnvelope_quoteId_idx" ON "QuoteESignEnvelope"("quoteId");`,
  `CREATE INDEX IF NOT EXISTS "QuoteESignEnvelope_organizationId_idx" ON "QuoteESignEnvelope"("organizationId");`,
  `DO $$ BEGIN
    CREATE TYPE "ProposalApprovalRequirement" AS ENUM ('AUTO_APPLY', 'REQUIRES_APPROVAL', 'BLOCKED');
  EXCEPTION
    WHEN duplicate_object THEN null;
  END $$;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "field" TEXT;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "currentValue" JSONB;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "proposedValue" JSONB;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "confidence" DOUBLE PRECISION;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "riskCategory" TEXT;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "approvalRequirement" "ProposalApprovalRequirement" DEFAULT 'REQUIRES_APPROVAL';`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "rejectionReason" TEXT;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "appliedById" TEXT;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "appliedAt" TIMESTAMP(3);`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "triggeringSignal" TEXT;`,
  `ALTER TABLE "CrmUpdateProposal" ADD COLUMN IF NOT EXISTS "source" TEXT;`,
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

