/*
  Warnings:

  - A unique constraint covering the columns `[organizationId,trigger,action]` on the table `AutomationWorkflow` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateIndex
CREATE UNIQUE INDEX "AutomationWorkflow_organizationId_trigger_action_key" ON "AutomationWorkflow"("organizationId", "trigger", "action");
