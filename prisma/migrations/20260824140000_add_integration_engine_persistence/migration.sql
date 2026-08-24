-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('HUBSPOT', 'SALESFORCE', 'ZOHO', 'SHOPIFY', 'STRIPE', 'RAZORPAY', 'GOOGLE_WORKSPACE', 'META_WHATSAPP', 'SLACK', 'CUSTOM_WEBHOOK', 'CUSTOM_API');

-- CreateEnum
CREATE TYPE "IntegrationCategory" AS ENUM ('CRM', 'ERP', 'ACCOUNTING', 'MARKETING', 'COMMUNICATION', 'ECOMMERCE', 'PAYMENT', 'STORAGE', 'CUSTOM');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'PENDING_AUTH', 'ERROR', 'PAUSED', 'DISCONNECTED');

-- CreateEnum
CREATE TYPE "IntegrationAuthType" AS ENUM ('OAUTH2', 'API_KEY', 'BEARER_TOKEN', 'BASIC_AUTH', 'WEBHOOK_SECRET', 'CUSTOM');

-- CreateEnum
CREATE TYPE "SyncDirection" AS ENUM ('INBOUND', 'OUTBOUND', 'BIDIRECTIONAL');

-- CreateEnum
CREATE TYPE "SyncTrigger" AS ENUM ('MANUAL', 'SCHEDULED', 'WEBHOOK', 'SYSTEM');

-- CreateEnum
CREATE TYPE "SyncStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCESS', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'IGNORED');

-- CreateTable Integration
CREATE TABLE "Integration" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "category" "IntegrationCategory" NOT NULL DEFAULT 'CUSTOM',
    "status" "IntegrationStatus" NOT NULL DEFAULT 'ACTIVE',
    "description" TEXT,
    "config" JSONB,
    "metadata" JSONB,
    "lastSyncedAt" TIMESTAMP(3),
    "errorMessage" TEXT,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Integration_pkey" PRIMARY KEY ("id")
);

-- CreateTable IntegrationCredential
CREATE TABLE "IntegrationCredential" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "authType" "IntegrationAuthType" NOT NULL DEFAULT 'API_KEY',
    "encryptedApiKey" TEXT,
    "encryptedAccessToken" TEXT,
    "encryptedRefreshToken" TEXT,
    "tokenExpiresAt" TIMESTAMP(3),
    "webhookSecret" TEXT,
    "clientId" TEXT,
    "clientSecret" TEXT,
    "metadata" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationCredential_pkey" PRIMARY KEY ("id")
);

-- CreateTable IntegrationMapping
CREATE TABLE "IntegrationMapping" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "sourceEntity" TEXT NOT NULL,
    "targetEntity" TEXT NOT NULL,
    "direction" "SyncDirection" NOT NULL DEFAULT 'INBOUND',
    "fieldMappings" JSONB NOT NULL,
    "transformRules" JSONB,
    "filterConfig" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationMapping_pkey" PRIMARY KEY ("id")
);

-- CreateTable SyncRun
CREATE TABLE "SyncRun" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "direction" "SyncDirection" NOT NULL DEFAULT 'INBOUND',
    "trigger" "SyncTrigger" NOT NULL DEFAULT 'MANUAL',
    "status" "SyncStatus" NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "totalRecords" INTEGER NOT NULL DEFAULT 0,
    "processedRecords" INTEGER NOT NULL DEFAULT 0,
    "successfulRecords" INTEGER NOT NULL DEFAULT 0,
    "failedRecords" INTEGER NOT NULL DEFAULT 0,
    "skippedRecords" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable SyncError
CREATE TABLE "SyncError" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "syncRunId" TEXT NOT NULL,
    "externalId" TEXT,
    "internalId" TEXT,
    "entityType" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT NOT NULL,
    "errorStack" TEXT,
    "rawPayload" JSONB,
    "retryable" BOOLEAN NOT NULL DEFAULT true,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncError_pkey" PRIMARY KEY ("id")
);

-- CreateTable SyncCursor
CREATE TABLE "SyncCursor" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "cursorKey" TEXT NOT NULL,
    "cursorValue" TEXT NOT NULL,
    "metadata" JSONB,
    "lastSyncedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SyncCursor_pkey" PRIMARY KEY ("id")
);

-- CreateTable WebhookEvent
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "integrationId" TEXT,
    "eventId" TEXT,
    "source" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'PENDING',
    "payload" JSONB NOT NULL,
    "headers" JSONB,
    "errorMessage" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Integration_organizationId_provider_name_key" ON "Integration"("organizationId", "provider", "name");
CREATE INDEX "Integration_organizationId_status_idx" ON "Integration"("organizationId", "status");
CREATE INDEX "Integration_organizationId_provider_idx" ON "Integration"("organizationId", "provider");
CREATE INDEX "Integration_organizationId_createdAt_idx" ON "Integration"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "IntegrationCredential_organizationId_integrationId_idx" ON "IntegrationCredential"("organizationId", "integrationId");
CREATE INDEX "IntegrationCredential_integrationId_isActive_idx" ON "IntegrationCredential"("integrationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationMapping_organizationId_integrationId_sourceEntity_targetEntity_direction_key" ON "IntegrationMapping"("organizationId", "integrationId", "sourceEntity", "targetEntity", "direction");
CREATE INDEX "IntegrationMapping_organizationId_integrationId_idx" ON "IntegrationMapping"("organizationId", "integrationId");
CREATE INDEX "IntegrationMapping_integrationId_sourceEntity_idx" ON "IntegrationMapping"("integrationId", "sourceEntity");
CREATE INDEX "IntegrationMapping_organizationId_targetEntity_idx" ON "IntegrationMapping"("organizationId", "targetEntity");

-- CreateIndex
CREATE INDEX "SyncRun_organizationId_integrationId_status_idx" ON "SyncRun"("organizationId", "integrationId", "status");
CREATE INDEX "SyncRun_organizationId_startedAt_idx" ON "SyncRun"("organizationId", "startedAt");
CREATE INDEX "SyncRun_integrationId_status_startedAt_idx" ON "SyncRun"("integrationId", "status", "startedAt");
CREATE INDEX "SyncRun_organizationId_status_idx" ON "SyncRun"("organizationId", "status");

-- CreateIndex
CREATE INDEX "SyncError_organizationId_syncRunId_idx" ON "SyncError"("organizationId", "syncRunId");
CREATE INDEX "SyncError_syncRunId_resolved_idx" ON "SyncError"("syncRunId", "resolved");
CREATE INDEX "SyncError_organizationId_resolved_createdAt_idx" ON "SyncError"("organizationId", "resolved", "createdAt");
CREATE INDEX "SyncError_organizationId_errorCode_idx" ON "SyncError"("organizationId", "errorCode");

-- CreateIndex
CREATE UNIQUE INDEX "SyncCursor_organizationId_integrationId_entityType_cursorKey_key" ON "SyncCursor"("organizationId", "integrationId", "entityType", "cursorKey");
CREATE INDEX "SyncCursor_organizationId_integrationId_idx" ON "SyncCursor"("organizationId", "integrationId");
CREATE INDEX "SyncCursor_integrationId_entityType_idx" ON "SyncCursor"("integrationId", "entityType");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_organizationId_source_eventId_key" ON "WebhookEvent"("organizationId", "source", "eventId");
CREATE INDEX "WebhookEvent_organizationId_status_receivedAt_idx" ON "WebhookEvent"("organizationId", "status", "receivedAt");
CREATE INDEX "WebhookEvent_organizationId_integrationId_idx" ON "WebhookEvent"("organizationId", "integrationId");
CREATE INDEX "WebhookEvent_source_eventType_receivedAt_idx" ON "WebhookEvent"("source", "eventType", "receivedAt");
CREATE INDEX "WebhookEvent_organizationId_eventType_idx" ON "WebhookEvent"("organizationId", "eventType");

-- AddForeignKey
ALTER TABLE "Integration" ADD CONSTRAINT "Integration_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationCredential" ADD CONSTRAINT "IntegrationCredential_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IntegrationCredential" ADD CONSTRAINT "IntegrationCredential_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationMapping" ADD CONSTRAINT "IntegrationMapping_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IntegrationMapping" ADD CONSTRAINT "IntegrationMapping_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncRun" ADD CONSTRAINT "SyncRun_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SyncRun" ADD CONSTRAINT "SyncRun_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncError" ADD CONSTRAINT "SyncError_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SyncError" ADD CONSTRAINT "SyncError_syncRunId_fkey" FOREIGN KEY ("syncRunId") REFERENCES "SyncRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SyncCursor" ADD CONSTRAINT "SyncCursor_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SyncCursor" ADD CONSTRAINT "SyncCursor_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WebhookEvent" ADD CONSTRAINT "WebhookEvent_integrationId_fkey" FOREIGN KEY ("integrationId") REFERENCES "Integration"("id") ON DELETE SET NULL ON UPDATE CASCADE;

