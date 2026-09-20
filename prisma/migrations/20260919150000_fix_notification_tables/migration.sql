-- Repair migration for notification tables that were not created in the earlier failed migration state.
-- The live database still contains the legacy "Notification" table from earlier migrations.
-- Prisma expects the mapped table name "notifications".

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = 'Notification'
    )
    AND NOT EXISTS (
        SELECT 1
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = 'notifications'
    ) THEN
        ALTER TABLE "Notification" RENAME TO "notifications";
    END IF;
END $$;

ALTER TABLE "notifications"
    ADD COLUMN IF NOT EXISTS "eventId" TEXT,
    ADD COLUMN IF NOT EXISTS "category" TEXT,
    ADD COLUMN IF NOT EXISTS "action" TEXT,
    ADD COLUMN IF NOT EXISTS "actorId" TEXT,
    ADD COLUMN IF NOT EXISTS "actorName" TEXT,
    ADD COLUMN IF NOT EXISTS "actorAvatar" TEXT,
    ADD COLUMN IF NOT EXISTS "dedupKey" TEXT,
    ADD COLUMN IF NOT EXISTS "groupKey" TEXT,
    ADD COLUMN IF NOT EXISTS "priority" TEXT NOT NULL DEFAULT 'normal',
    ADD COLUMN IF NOT EXISTS "metadata" JSONB,
    ADD COLUMN IF NOT EXISTS "deepLink" TEXT,
    ADD COLUMN IF NOT EXISTS "readAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "notification_events" (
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

CREATE UNIQUE INDEX IF NOT EXISTS "notification_events_eventId_key"
    ON "notification_events"("eventId");

CREATE INDEX IF NOT EXISTS "notification_events_organizationId_eventType_idx"
    ON "notification_events"("organizationId", "eventType");

CREATE INDEX IF NOT EXISTS "notification_events_createdAt_idx"
    ON "notification_events"("createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "notification_events_organizationId_idempotencyKey_key"
    ON "notification_events"("organizationId", "idempotencyKey");

CREATE TABLE IF NOT EXISTS "notification_rules" (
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

CREATE INDEX IF NOT EXISTS "notification_rules_organizationId_enabled_idx"
    ON "notification_rules"("organizationId", "enabled");

CREATE INDEX IF NOT EXISTS "notification_rules_organizationId_eventType_idx"
    ON "notification_rules"("organizationId", "eventType");

CREATE TABLE IF NOT EXISTS "notification_preferences" (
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

CREATE UNIQUE INDEX IF NOT EXISTS "notification_preferences_organizationId_userId_category_key"
    ON "notification_preferences"("organizationId", "userId", "category");

CREATE INDEX IF NOT EXISTS "notification_preferences_userId_idx"
    ON "notification_preferences"("userId");

CREATE TABLE IF NOT EXISTS "notification_deliveries" (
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

CREATE INDEX IF NOT EXISTS "notification_deliveries_notificationId_channel_idx"
    ON "notification_deliveries"("notificationId", "channel");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'notification_events_organizationId_fkey'
    ) THEN
        ALTER TABLE "notification_events"
        ADD CONSTRAINT "notification_events_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'notification_rules_organizationId_fkey'
    ) THEN
        ALTER TABLE "notification_rules"
        ADD CONSTRAINT "notification_rules_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'notification_preferences_organizationId_fkey'
    ) THEN
        ALTER TABLE "notification_preferences"
        ADD CONSTRAINT "notification_preferences_organizationId_fkey"
        FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'notification_preferences_userId_fkey'
    ) THEN
        ALTER TABLE "notification_preferences"
        ADD CONSTRAINT "notification_preferences_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'notification_deliveries_notificationId_fkey'
    ) THEN
        ALTER TABLE "notification_deliveries"
        ADD CONSTRAINT "notification_deliveries_notificationId_fkey"
        FOREIGN KEY ("notificationId") REFERENCES "notifications"("id")
        ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'notifications_eventId_fkey'
    ) THEN
        ALTER TABLE "notifications"
        ADD CONSTRAINT "notifications_eventId_fkey"
        FOREIGN KEY ("eventId") REFERENCES "notification_events"("id")
        ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
