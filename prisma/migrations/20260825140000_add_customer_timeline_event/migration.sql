-- CreateTable
CREATE TABLE "CustomerTimelineEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "channel" TEXT,
    "confidence" DOUBLE PRECISION,
    "payloadVersion" TEXT NOT NULL DEFAULT '1.0',
    "metadata" JSONB,
    "externalId" TEXT,
    "provenance" JSONB,
    "actorId" TEXT,
    "actorName" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CustomerTimelineEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomerTimelineEvent_organizationId_customerId_timestamp_idx" ON "CustomerTimelineEvent"("organizationId", "customerId", "timestamp" DESC);

-- CreateIndex
CREATE INDEX "CustomerTimelineEvent_organizationId_source_externalId_idx" ON "CustomerTimelineEvent"("organizationId", "source", "externalId");

-- CreateIndex
CREATE INDEX "CustomerTimelineEvent_organizationId_customerId_eventType_idx" ON "CustomerTimelineEvent"("organizationId", "customerId", "eventType");

-- AddForeignKey
ALTER TABLE "CustomerTimelineEvent" ADD CONSTRAINT "CustomerTimelineEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerTimelineEvent" ADD CONSTRAINT "CustomerTimelineEvent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;
