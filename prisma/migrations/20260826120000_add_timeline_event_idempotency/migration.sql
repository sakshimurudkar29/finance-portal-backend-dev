ALTER TABLE "CustomerTimelineEvent"
ADD COLUMN "sourceEventId" TEXT,
ADD COLUMN "idempotencyKey" TEXT;

UPDATE "CustomerTimelineEvent"
SET "sourceEventId" = "id",
    "idempotencyKey" = CONCAT('legacy:', "id");

ALTER TABLE "CustomerTimelineEvent"
ALTER COLUMN "sourceEventId" SET NOT NULL,
ALTER COLUMN "idempotencyKey" SET NOT NULL;

CREATE UNIQUE INDEX "CustomerTimelineEvent_organizationId_idempotencyKey_key"
ON "CustomerTimelineEvent"("organizationId", "idempotencyKey");

CREATE INDEX "CustomerTimelineEvent_organizationId_sourceEventId_idx"
ON "CustomerTimelineEvent"("organizationId", "sourceEventId");
