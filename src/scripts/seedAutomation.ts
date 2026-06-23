import { prisma } from "../lib/prisma"; // ⚠️ adjust if path differs
import { AutomationTrigger, AutomationAction } from "@prisma/client";

export async function seedAutomation() {
  const orgs = await prisma.organization.findMany();

  for (const org of orgs) {
    await prisma.automationWorkflow.createMany({
      data: [
        {
          organizationId: org.id,
          name: "Lead Assign",
          trigger: AutomationTrigger.LEAD_CREATED,
          action: AutomationAction.ASSIGN_USER,
        },
        {
          organizationId: org.id,
          name: "Deal Won",
          trigger: AutomationTrigger.DEAL_WON,
          action: AutomationAction.SEND_NOTIFICATION,
        },
        {
          organizationId: org.id,
          name: "Leave Apply",
          trigger: AutomationTrigger.LEAVE_APPLIED,
          action: AutomationAction.NOTIFY_MANAGER,
        },
        {
          organizationId: org.id,
          name: "Task Overdue",
          trigger: AutomationTrigger.TASK_OVERDUE,
          action: AutomationAction.SEND_REMINDER,
        },
        {
          organizationId: org.id,
          name: "Lead Round Robin",
          trigger: AutomationTrigger.LEAD_CREATED,
          action: AutomationAction.ROUND_ROBIN_ASSIGN,
        },
      ],
      skipDuplicates: true,
    });
  }
}