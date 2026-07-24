-- CreateEnum
CREATE TYPE "ReminderStatus" AS ENUM ('PENDING', 'SNOOZED', 'COMPLETED', 'SKIPPED');

CREATE TYPE "ReminderChannel" AS ENUM ('EMAIL', 'WHATSAPP', 'BROWSER');

CREATE TYPE "ReminderRecurrence" AS ENUM ('NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY');

CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'SCHEDULED', 'COMPLETED', 'MISSED', 'ESCALATED');

-- CreateTable
CREATE TABLE "Reminder" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT,
    "assignedToId" TEXT,
    "createdById" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "ReminderStatus" NOT NULL DEFAULT 'PENDING',
    "channel" "ReminderChannel" NOT NULL DEFAULT 'BROWSER',
    "recurrence" "ReminderRecurrence" NOT NULL DEFAULT 'NONE',
    "snoozedUntil" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Reminder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadFollowUp" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "assignedToId" TEXT,
    "createdById" TEXT NOT NULL,
    "title" TEXT,
    "summary" TEXT,
    "callNotes" TEXT,
    "meetingNotes" TEXT,
    "nextFollowUpAt" TIMESTAMP(3),
    "priority" "TaskPriority" NOT NULL DEFAULT 'MEDIUM',
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LeadFollowUp_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Reminder_organizationId_status_dueAt_idx" ON "Reminder"("organizationId", "status", "dueAt");

-- CreateIndex
CREATE INDEX "Reminder_leadId_status_idx" ON "Reminder"("leadId", "status");

-- CreateIndex
CREATE INDEX "Reminder_assignedToId_idx" ON "Reminder"("assignedToId");

-- CreateIndex
CREATE INDEX "LeadFollowUp_organizationId_status_nextFollowUpAt_idx" ON "LeadFollowUp"("organizationId", "status", "nextFollowUpAt");

-- CreateIndex
CREATE INDEX "LeadFollowUp_leadId_status_idx" ON "LeadFollowUp"("leadId", "status");

-- CreateIndex
CREATE INDEX "LeadFollowUp_assignedToId_idx" ON "LeadFollowUp"("assignedToId");

-- AddForeignKey
ALTER TABLE "Reminder"
ADD CONSTRAINT "Reminder_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Reminder"
ADD CONSTRAINT "Reminder_leadId_fkey"
FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Reminder"
ADD CONSTRAINT "Reminder_assignedToId_fkey"
FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Reminder"
ADD CONSTRAINT "Reminder_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadFollowUp"
ADD CONSTRAINT "LeadFollowUp_organizationId_fkey"
FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LeadFollowUp"
ADD CONSTRAINT "LeadFollowUp_leadId_fkey"
FOREIGN KEY ("leadId") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LeadFollowUp"
ADD CONSTRAINT "LeadFollowUp_assignedToId_fkey"
FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LeadFollowUp"
ADD CONSTRAINT "LeadFollowUp_createdById_fkey"
FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
