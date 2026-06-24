-- CreateEnum
CREATE TYPE "AutomationTrigger" AS ENUM ('LEAD_CREATED', 'DEAL_WON', 'LEAVE_APPLIED', 'TASK_OVERDUE');

-- CreateEnum
CREATE TYPE "AutomationAction" AS ENUM ('ASSIGN_USER', 'ROUND_ROBIN_ASSIGN', 'SEND_NOTIFICATION', 'NOTIFY_MANAGER', 'SEND_REMINDER');

-- AlterEnum
ALTER TYPE "ProjectStatus" ADD VALUE 'NEW';

-- DropIndex
DROP INDEX "ProjectMember_projectId_userId_key";

-- AlterTable
ALTER TABLE "Knowledge" ALTER COLUMN "tags" DROP DEFAULT;

-- CreateTable
CREATE TABLE "AutomationWorkflow" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" "AutomationTrigger" NOT NULL,
    "action" "AutomationAction" NOT NULL,
    "config" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationWorkflow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutomationWorkflow_organizationId_idx" ON "AutomationWorkflow"("organizationId");

-- CreateIndex
CREATE INDEX "AutomationWorkflow_trigger_idx" ON "AutomationWorkflow"("trigger");

-- CreateIndex
CREATE INDEX "TeamMessage_type_idx" ON "TeamMessage"("type");

-- AddForeignKey
ALTER TABLE "AutomationWorkflow" ADD CONSTRAINT "AutomationWorkflow_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
