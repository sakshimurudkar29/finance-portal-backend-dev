-- CreateEnum OpportunityType
CREATE TYPE "OpportunityType" AS ENUM ('NEW_BUSINESS', 'RENEWAL', 'EXPANSION', 'CROSS_SELL', 'UPSELL');

-- CreateEnum ChannelType
CREATE TYPE "ChannelType" AS ENUM ('DIRECT', 'RESELLER', 'DISTRIBUTOR', 'REFERRAL', 'CO_SELL', 'SYSTEM_INTEGRATOR');

-- CreateEnum NbaActionType
CREATE TYPE "NbaActionType" AS ENUM ('SCHEDULE_MEETING', 'SEND_FOLLOW_UP', 'REQUEST_DISCOUNT_APPROVAL', 'UPDATE_CLOSE_DATE', 'TRIGGER_AGENT_TASK', 'LEGAL_ESCALATION');

-- CreateEnum NbaProposalStatus
CREATE TYPE "NbaProposalStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED');

-- CreateTable LegalEntity
CREATE TABLE "LegalEntity" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "registrationNumber" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LegalEntity_pkey" PRIMARY KEY ("id")
);

-- CreateTable DealSharedOwner
CREATE TABLE "DealSharedOwner" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'CO_OWNER',
    "splitPercentage" DOUBLE PRECISION NOT NULL DEFAULT 0.0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealSharedOwner_pkey" PRIMARY KEY ("id")
);

-- CreateTable DealNbaProposal
CREATE TABLE "DealNbaProposal" (
    "id" TEXT NOT NULL,
    "dealId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "actionType" "NbaActionType" NOT NULL,
    "title" TEXT NOT NULL,
    "rationale" TEXT NOT NULL,
    "evidenceReferences" JSONB NOT NULL DEFAULT '[]',
    "priority" TEXT NOT NULL DEFAULT 'HIGH',
    "status" "NbaProposalStatus" NOT NULL DEFAULT 'PENDING',
    "suggestedPayload" JSONB NOT NULL DEFAULT '{}',
    "decisionNotes" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "executionId" TEXT,
    "executedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealNbaProposal_pkey" PRIMARY KEY ("id")
);

-- AlterTable Deal
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "opportunityType" "OpportunityType" NOT NULL DEFAULT 'NEW_BUSINESS';
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "region" TEXT;
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "legalEntityId" TEXT;
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "channelType" "ChannelType" NOT NULL DEFAULT 'DIRECT';
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "partnerId" TEXT;
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "partnerName" TEXT;
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "partnerSplitPercentage" DOUBLE PRECISION NOT NULL DEFAULT 0.0;
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "parentSubscriptionId" TEXT;
ALTER TABLE "Deal" ADD COLUMN IF NOT EXISTS "productId" TEXT;

-- CreateIndex LegalEntity
CREATE UNIQUE INDEX "LegalEntity_organizationId_code_key" ON "LegalEntity"("organizationId", "code");
CREATE INDEX "LegalEntity_organizationId_idx" ON "LegalEntity"("organizationId");
CREATE INDEX "LegalEntity_organizationId_isActive_idx" ON "LegalEntity"("organizationId", "isActive");

-- CreateIndex DealSharedOwner
CREATE INDEX "DealSharedOwner_dealId_idx" ON "DealSharedOwner"("dealId");
CREATE INDEX "DealSharedOwner_organizationId_idx" ON "DealSharedOwner"("organizationId");
CREATE INDEX "DealSharedOwner_userId_idx" ON "DealSharedOwner"("userId");

-- CreateIndex DealNbaProposal
CREATE INDEX "DealNbaProposal_dealId_idx" ON "DealNbaProposal"("dealId");
CREATE INDEX "DealNbaProposal_organizationId_idx" ON "DealNbaProposal"("organizationId");
CREATE INDEX "DealNbaProposal_status_idx" ON "DealNbaProposal"("status");
CREATE INDEX "DealNbaProposal_organizationId_status_idx" ON "DealNbaProposal"("organizationId", "status");
CREATE INDEX "DealNbaProposal_executionId_idx" ON "DealNbaProposal"("executionId");

-- CreateIndex Deal
CREATE INDEX "Deal_opportunityType_idx" ON "Deal"("opportunityType");
CREATE INDEX "Deal_legalEntityId_idx" ON "Deal"("legalEntityId");
CREATE INDEX "Deal_productId_idx" ON "Deal"("productId");
CREATE INDEX "Deal_parentSubscriptionId_idx" ON "Deal"("parentSubscriptionId");

-- AddForeignKey LegalEntity
ALTER TABLE "LegalEntity" ADD CONSTRAINT "LegalEntity_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey DealSharedOwner
ALTER TABLE "DealSharedOwner" ADD CONSTRAINT "DealSharedOwner_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealSharedOwner" ADD CONSTRAINT "DealSharedOwner_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealSharedOwner" ADD CONSTRAINT "DealSharedOwner_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey DealNbaProposal
ALTER TABLE "DealNbaProposal" ADD CONSTRAINT "DealNbaProposal_dealId_fkey" FOREIGN KEY ("dealId") REFERENCES "Deal"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealNbaProposal" ADD CONSTRAINT "DealNbaProposal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DealNbaProposal" ADD CONSTRAINT "DealNbaProposal_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey Deal
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_legalEntityId_fkey" FOREIGN KEY ("legalEntityId") REFERENCES "LegalEntity"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_parentSubscriptionId_fkey" FOREIGN KEY ("parentSubscriptionId") REFERENCES "Subscription"("id") ON DELETE SET NULL ON UPDATE CASCADE;

