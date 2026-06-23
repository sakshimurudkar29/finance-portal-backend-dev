import { prisma } from "../lib/prisma";
import { AutomationTrigger, AutomationAction } from "@prisma/client"; 

export async function runAutomation(trigger: AutomationTrigger, payload: any) {

  const workflows = await prisma.automationWorkflow.findMany({
    where: {
      trigger, 
      isActive: true,
      organizationId: payload.organizationId,
    },
  });
  
  for (const wf of workflows) {

    switch (wf.action) {

      case AutomationAction.ASSIGN_USER: 
        if (payload.leadId) {
          await prisma.lead.update({
            where: { id: payload.leadId },
            data: { assignedToId: (wf.config as any)?.userId || null }, //  config is JSON
          });
        }
        break;

      case AutomationAction.ROUND_ROBIN_ASSIGN: 
        const users = await prisma.user.findMany({
          where: { organizationId: payload.organizationId },
        });
        
        if (users.length > 0 && payload.leadId) {
          const randomUser = users[Math.floor(Math.random() * users.length)];

          await prisma.lead.update({
            where: { id: payload.leadId },
            data: { assignedToId: randomUser.id },
          });
        }
        break;

      case AutomationAction.SEND_NOTIFICATION: 
        console.log("=====================================================>>>>>>> Notify: Deal Won");
        break;

      case AutomationAction.NOTIFY_MANAGER: 
        console.log("=====================================================>>>>>>> Notify Manager: Leave Applied");
        break;

      case AutomationAction.SEND_REMINDER: 
        console.log("=====================================================>>>>>>> Reminder: Task overdue");
        break;
    }
  }
}