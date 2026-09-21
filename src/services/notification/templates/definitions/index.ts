import { NotificationTemplateDefinition } from "../templateTypes";
import { leadTemplates } from "./lead.templates";
import { dealTemplates } from "./deal.templates";
import { taskTemplates } from "./task.templates";
import { communicationTemplates } from "./communication.templates";
import { financeTemplates } from "./finance.templates";
import { projectTemplates } from "./project.templates";
import { meetingTemplates } from "./meeting.templates";
import { systemTemplates } from "./system.templates";
import { hrTemplates } from "./hr.templates";
import { marketingTemplates } from "./marketing.templates";
import { documentTemplates } from "./document.templates";

export const allTemplateDefinitions: NotificationTemplateDefinition[] = [
  ...leadTemplates,
  ...dealTemplates,
  ...taskTemplates,
  ...communicationTemplates,
  ...financeTemplates,
  ...projectTemplates,
  ...meetingTemplates,
  ...systemTemplates,
  ...hrTemplates,
  ...marketingTemplates,
  ...documentTemplates,
];

