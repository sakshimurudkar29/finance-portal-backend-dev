/*
  Warnings:

  - You are about to drop the `Notification` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[organizationId,fromNodeId,toNodeId,relationshipType]` on the table `CustomerGraphEdge` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[externalId]` on the table `Lead` will be added. If there are existing duplicate values, this will fail.

*/
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_type WHERE typname = 'InfluenceLevel'
  ) THEN
    CREATE TYPE "InfluenceLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
  END IF;
END $$;

-- CreateEnum
CREATE TYPE "ProposalRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'APPLIED');

-- CreateEnum
CREATE TYPE "AgentRiskTier" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AgentPermissionLevel" AS ENUM ('READ_ONLY', 'SUGGEST', 'EXECUTE_WITH_APPROVAL', 'EXECUTE_WITHIN_LIMITS', 'AUTONOMOUS');

-- CreateEnum
CREATE TYPE "AgentStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'DRAFT', 'DEPRECATED');

-- CreateEnum
CREATE TYPE "AgentPolicyType" AS ENUM ('SECURITY', 'DATA_PRIVACY', 'EXECUTION_LIMIT', 'MODEL_SAFETY');

-- CreateEnum
CREATE TYPE "ToolCategory" AS ENUM ('CRM', 'COMMUNICATION', 'CALENDAR', 'TASKS', 'WORKFLOWS', 'INTEGRATIONS', 'REPORTS', 'SYSTEM');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'EXECUTED', 'FAILED');

-- CreateEnum
CREATE TYPE "ExecutionInitiator" AS ENUM ('USER', 'SCHEDULED_CRON', 'WORKFLOW_EVENT', 'API_SYSTEM');

-- CreateEnum
CREATE TYPE "ExecutionLedgerStatus" AS ENUM ('SUCCESS', 'FAILED', 'SUGGESTION_ONLY', 'APPROVAL_REQUIRED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "MemoryScope" AS ENUM ('ORGANIZATION', 'USER', 'CUSTOMER', 'AGENT');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'GraphRelationshipType' AND e.enumlabel = 'PARENT_OF'
  ) THEN
    ALTER TYPE "GraphRelationshipType" ADD VALUE 'PARENT_OF';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'GraphRelationshipType' AND e.enumlabel = 'SUBSIDIARY_OF'
  ) THEN
    ALTER TYPE "GraphRelationshipType" ADD VALUE 'SUBSIDIARY_OF';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'GraphRelationshipType' AND e.enumlabel = 'PARTNER_OF'
  ) THEN
    ALTER TYPE "GraphRelationshipType" ADD VALUE 'PARTNER_OF';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'GraphRelationshipType' AND e.enumlabel = 'DECISION_MAKER_OF'
  ) THEN
    ALTER TYPE "GraphRelationshipType" ADD VALUE 'DECISION_MAKER_OF';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'GraphRelationshipType' AND e.enumlabel = 'INFLUENCER_OF'
  ) THEN
    ALTER TYPE "GraphRelationshipType" ADD VALUE 'INFLUENCER_OF';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'GraphRelationshipType' AND e.enumlabel = 'BUYING_COMMITTEE_MEMBER_OF'
  ) THEN
    ALTER TYPE "GraphRelationshipType" ADD VALUE 'BUYING_COMMITTEE_MEMBER_OF';
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'GraphRelationshipType' AND e.enumlabel = 'RELATED_ACCOUNT_OF'
  ) THEN
    ALTER TYPE "GraphRelationshipType" ADD VALUE 'RELATED_ACCOUNT_OF';
  END IF;
END $$;

-- DropForeignKey
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "Notification" DROP CONSTRAINT "Notification_userId_fkey";

-- AlterTable
ALTER TABLE "Customer" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "CustomerEnrichmentField" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "CustomerGraphEdge" ADD COLUMN IF NOT EXISTS "influenceLevel" "InfluenceLevel",
ADD COLUMN IF NOT EXISTS "role" TEXT;

-- AlterTable
ALTER TABLE "CustomerScoringConfig" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "Lead" ADD COLUMN IF NOT EXISTS "externalId" TEXT;

-- AlterTable
ALTER TABLE "LeadEnrichmentField" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "LeadQualification" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- AlterTable
ALTER TABLE "OrgScoringConfig" ALTER COLUMN "aiConfidenceThreshold" DROP NOT NULL;

-- AlterTable
ALTER TABLE "ProjectMember" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- DropTable
DROP TABLE "Notification";

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'normal',
    "entityType" TEXT,
    "entityId" TEXT,
    "deepLink" TEXT,
    "metadata" JSONB,
    "eventId" TEXT,
    "category" TEXT,
    "action" TEXT,
    "actorId" TEXT,
    "actorName" TEXT,
    "actorAvatar" TEXT,
    "dedupKey" TEXT,
    "groupKey" TEXT,
    "read" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_events" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "aggregateType" TEXT NOT NULL,
    "aggregateId" TEXT NOT NULL,
    "actorId" TEXT,
    "payload" JSONB NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_rules" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "conditions" JSONB NOT NULL,
    "actions" JSONB NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "channels" JSONB NOT NULL,
    "quietHoursStart" TEXT,
    "quietHoursEnd" TEXT,
    "dnd" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CrmUpdateProposal" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "targetEntityType" TEXT NOT NULL,
    "targetEntityId" TEXT NOT NULL,
    "fieldChanges" JSONB NOT NULL,
    "evidenceIds" TEXT[],
    "riskLevel" "ProposalRiskLevel" NOT NULL,
    "rationale" TEXT NOT NULL,
    "status" "ProposalStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CrmUpdateProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Agent" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "riskTier" "AgentRiskTier" NOT NULL DEFAULT 'MEDIUM',
    "permissionLevel" "AgentPermissionLevel" NOT NULL DEFAULT 'SUGGEST',
    "status" "AgentStatus" NOT NULL DEFAULT 'ACTIVE',
    "allowedTools" TEXT[],
    "dataScope" JSONB NOT NULL DEFAULT '[]',
    "modelPolicy" JSONB NOT NULL DEFAULT '{}',
    "memoryPolicy" JSONB NOT NULL DEFAULT '{}',
    "organizationId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Agent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentVersion" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "changelog" TEXT,
    "modelPolicy" JSONB NOT NULL DEFAULT '{}',
    "memoryPolicy" JSONB NOT NULL DEFAULT '{}',
    "allowedTools" TEXT[],
    "dataScope" JSONB NOT NULL DEFAULT '[]',
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentPermission" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "permissionLevel" "AgentPermissionLevel" NOT NULL DEFAULT 'SUGGEST',
    "resource" TEXT NOT NULL DEFAULT '*',
    "actions" TEXT[],
    "limits" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentPermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentPolicy" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Default Security Policy',
    "policyType" "AgentPolicyType" NOT NULL DEFAULT 'SECURITY',
    "rules" JSONB NOT NULL DEFAULT '{}',
    "isEnforced" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolDefinition" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "category" "ToolCategory" NOT NULL DEFAULT 'CRM',
    "description" TEXT NOT NULL,
    "riskTier" "AgentRiskTier" NOT NULL DEFAULT 'MEDIUM',
    "isSensitive" BOOLEAN NOT NULL DEFAULT false,
    "parametersSchema" JSONB NOT NULL DEFAULT '{}',
    "outputSchema" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ToolDefinition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ToolPolicy" (
    "id" TEXT NOT NULL,
    "toolId" TEXT NOT NULL,
    "agentId" TEXT,
    "organizationId" TEXT,
    "permissionLevel" "AgentPermissionLevel" NOT NULL DEFAULT 'SUGGEST',
    "requireApproval" BOOLEAN NOT NULL DEFAULT false,
    "maxDailyExecutions" INTEGER,
    "allowedActions" TEXT[],
    "rules" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ToolPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentApprovalRequest" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "toolId" TEXT,
    "toolName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actionPreview" JSONB NOT NULL DEFAULT '{}',
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "impact" TEXT NOT NULL DEFAULT 'Standard sensitive action request',
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "organizationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentApprovalRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentExecutionLedger" (
    "id" TEXT NOT NULL,
    "agentId" TEXT NOT NULL,
    "agentVersion" TEXT NOT NULL DEFAULT '1.0.0',
    "initiatorType" "ExecutionInitiator" NOT NULL DEFAULT 'USER',
    "initiatorUserId" TEXT,
    "organizationId" TEXT,
    "modelUsed" TEXT NOT NULL DEFAULT 'gemini-2.5-pro',
    "promptInput" JSONB NOT NULL DEFAULT '{}',
    "executionPlan" JSONB NOT NULL DEFAULT '[]',
    "toolCalls" JSONB NOT NULL DEFAULT '[]',
    "outputResult" JSONB NOT NULL DEFAULT '{}',
    "approvalRequestId" TEXT,
    "status" "ExecutionLedgerStatus" NOT NULL DEFAULT 'SUCCESS',
    "errorMessage" TEXT,
    "durationMs" INTEGER,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AgentExecutionLedger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentMemory" (
    "id" TEXT NOT NULL,
    "scope" "MemoryScope" NOT NULL DEFAULT 'AGENT',
    "organizationId" TEXT,
    "userId" TEXT,
    "customerId" TEXT,
    "agentId" TEXT,
    "memoryKey" TEXT NOT NULL,
    "memoryValue" JSONB NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'fact',
    "retentionDays" INTEGER NOT NULL DEFAULT 30,
    "expiresAt" TIMESTAMP(3),
    "isDeleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AgentMemory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_organizationId_userId_idx" ON "notifications"("organizationId", "userId");

-- CreateIndex
CREATE INDEX "notifications_userId_read_idx" ON "notifications"("userId", "read");

-- CreateIndex
CREATE INDEX "notifications_createdAt_idx" ON "notifications"("createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_priority_idx" ON "notifications"("userId", "priority");

-- CreateIndex
CREATE INDEX "notifications_dedupKey_idx" ON "notifications"("dedupKey");

-- CreateIndex
CREATE INDEX "notifications_groupKey_idx" ON "notifications"("groupKey");

-- CreateIndex
CREATE INDEX "notifications_category_idx" ON "notifications"("category");

-- CreateIndex
CREATE INDEX "notifications_archivedAt_idx" ON "notifications"("archivedAt");

-- CreateIndex
CREATE INDEX "notifications_eventId_idx" ON "notifications"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_events_eventId_key" ON "notification_events"("eventId");

-- CreateIndex
CREATE INDEX "notification_events_organizationId_eventType_idx" ON "notification_events"("organizationId", "eventType");

-- CreateIndex
CREATE INDEX "notification_events_createdAt_idx" ON "notification_events"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "notification_events_organizationId_idempotencyKey_key" ON "notification_events"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "notification_rules_organizationId_enabled_idx" ON "notification_rules"("organizationId", "enabled");

-- CreateIndex
CREATE INDEX "notification_rules_organizationId_eventType_idx" ON "notification_rules"("organizationId", "eventType");

-- CreateIndex
CREATE INDEX "notification_preferences_userId_idx" ON "notification_preferences"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_organizationId_userId_category_key" ON "notification_preferences"("organizationId", "userId", "category");

-- CreateIndex
CREATE INDEX "notification_deliveries_notificationId_channel_idx" ON "notification_deliveries"("notificationId", "channel");

-- CreateIndex
CREATE INDEX "CrmUpdateProposal_organizationId_idx" ON "CrmUpdateProposal"("organizationId");

-- CreateIndex
CREATE INDEX "CrmUpdateProposal_targetEntityType_targetEntityId_idx" ON "CrmUpdateProposal"("targetEntityType", "targetEntityId");

-- CreateIndex
CREATE UNIQUE INDEX "Agent_slug_key" ON "Agent"("slug");

-- CreateIndex
CREATE INDEX "Agent_organizationId_idx" ON "Agent"("organizationId");

-- CreateIndex
CREATE INDEX "Agent_status_idx" ON "Agent"("status");

-- CreateIndex
CREATE INDEX "Agent_riskTier_idx" ON "Agent"("riskTier");

-- CreateIndex
CREATE INDEX "AgentVersion_agentId_idx" ON "AgentVersion"("agentId");

-- CreateIndex
CREATE UNIQUE INDEX "AgentVersion_agentId_version_key" ON "AgentVersion"("agentId", "version");

-- CreateIndex
CREATE INDEX "AgentPermission_agentId_idx" ON "AgentPermission"("agentId");

-- CreateIndex
CREATE INDEX "AgentPolicy_agentId_idx" ON "AgentPolicy"("agentId");

-- CreateIndex
CREATE UNIQUE INDEX "ToolDefinition_name_key" ON "ToolDefinition"("name");

-- CreateIndex
CREATE INDEX "ToolDefinition_category_idx" ON "ToolDefinition"("category");

-- CreateIndex
CREATE INDEX "ToolDefinition_riskTier_idx" ON "ToolDefinition"("riskTier");

-- CreateIndex
CREATE INDEX "ToolPolicy_toolId_idx" ON "ToolPolicy"("toolId");

-- CreateIndex
CREATE INDEX "ToolPolicy_agentId_idx" ON "ToolPolicy"("agentId");

-- CreateIndex
CREATE INDEX "ToolPolicy_organizationId_idx" ON "ToolPolicy"("organizationId");

-- CreateIndex
CREATE INDEX "AgentApprovalRequest_agentId_idx" ON "AgentApprovalRequest"("agentId");

-- CreateIndex
CREATE INDEX "AgentApprovalRequest_status_idx" ON "AgentApprovalRequest"("status");

-- CreateIndex
CREATE INDEX "AgentApprovalRequest_organizationId_idx" ON "AgentApprovalRequest"("organizationId");

-- CreateIndex
CREATE INDEX "AgentApprovalRequest_expiresAt_idx" ON "AgentApprovalRequest"("expiresAt");

-- CreateIndex
CREATE INDEX "AgentExecutionLedger_agentId_idx" ON "AgentExecutionLedger"("agentId");

-- CreateIndex
CREATE INDEX "AgentExecutionLedger_status_idx" ON "AgentExecutionLedger"("status");

-- CreateIndex
CREATE INDEX "AgentExecutionLedger_organizationId_idx" ON "AgentExecutionLedger"("organizationId");

-- CreateIndex
CREATE INDEX "AgentExecutionLedger_executedAt_idx" ON "AgentExecutionLedger"("executedAt");

-- CreateIndex
CREATE INDEX "AgentMemory_scope_idx" ON "AgentMemory"("scope");

-- CreateIndex
CREATE INDEX "AgentMemory_organizationId_idx" ON "AgentMemory"("organizationId");

-- CreateIndex
CREATE INDEX "AgentMemory_userId_idx" ON "AgentMemory"("userId");

-- CreateIndex
CREATE INDEX "AgentMemory_customerId_idx" ON "AgentMemory"("customerId");

-- CreateIndex
CREATE INDEX "AgentMemory_agentId_idx" ON "AgentMemory"("agentId");

-- CreateIndex
CREATE INDEX "AgentMemory_memoryKey_idx" ON "AgentMemory"("memoryKey");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CustomerGraphEdge_organizationId_fromNodeId_toNodeId_relati_key" ON "CustomerGraphEdge"("organizationId", "fromNodeId", "toNodeId", "relationshipType");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Lead_externalId_key" ON "Lead"("externalId");

-- CreateIndex
CREATE INDEX "WorkspaceDatabase_organizationId_idx" ON "WorkspaceDatabase"("organizationId");

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "notification_events"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_events" ADD CONSTRAINT "notification_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_rules" ADD CONSTRAINT "notification_rules_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmUpdateProposal" ADD CONSTRAINT "CrmUpdateProposal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrmUpdateProposal" ADD CONSTRAINT "CrmUpdateProposal_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Agent" ADD CONSTRAINT "Agent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentVersion" ADD CONSTRAINT "AgentVersion_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentVersion" ADD CONSTRAINT "AgentVersion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentPermission" ADD CONSTRAINT "AgentPermission_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentPolicy" ADD CONSTRAINT "AgentPolicy_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolPolicy" ADD CONSTRAINT "ToolPolicy_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "ToolDefinition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolPolicy" ADD CONSTRAINT "ToolPolicy_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ToolPolicy" ADD CONSTRAINT "ToolPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApprovalRequest" ADD CONSTRAINT "AgentApprovalRequest_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApprovalRequest" ADD CONSTRAINT "AgentApprovalRequest_toolId_fkey" FOREIGN KEY ("toolId") REFERENCES "ToolDefinition"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApprovalRequest" ADD CONSTRAINT "AgentApprovalRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApprovalRequest" ADD CONSTRAINT "AgentApprovalRequest_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentApprovalRequest" ADD CONSTRAINT "AgentApprovalRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentExecutionLedger" ADD CONSTRAINT "AgentExecutionLedger_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentExecutionLedger" ADD CONSTRAINT "AgentExecutionLedger_initiatorUserId_fkey" FOREIGN KEY ("initiatorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentExecutionLedger" ADD CONSTRAINT "AgentExecutionLedger_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentExecutionLedger" ADD CONSTRAINT "AgentExecutionLedger_approvalRequestId_fkey" FOREIGN KEY ("approvalRequestId") REFERENCES "AgentApprovalRequest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentMemory" ADD CONSTRAINT "AgentMemory_agentId_fkey" FOREIGN KEY ("agentId") REFERENCES "Agent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX IF EXISTS "CustomerScoreSnapshot_organizationId_customerId_calculatedAt_id" RENAME TO "CustomerScoreSnapshot_organizationId_customerId_calculatedA_idx";

-- RenameIndex
ALTER INDEX IF EXISTS "DealWinProbabilitySnapshot_organizationId_predictionTimestamp_i" RENAME TO "DealWinProbabilitySnapshot_organizationId_predictionTimesta_idx";

-- RenameIndex
ALTER INDEX IF EXISTS "IntegrationMapping_organizationId_integrationId_sourceEntity_ta" RENAME TO "IntegrationMapping_organizationId_integrationId_sourceEntit_key";

-- RenameIndex
ALTER INDEX IF EXISTS "OrganizationExchangeRate_organizationId_sourceCurrency_targe_ke" RENAME TO "OrganizationExchangeRate_organizationId_sourceCurrency_targ_key";

-- RenameIndex
ALTER INDEX IF EXISTS "SyncCursor_organizationId_integrationId_entityType_cursorKey_ke" RENAME TO "SyncCursor_organizationId_integrationId_entityType_cursorKe_key";
