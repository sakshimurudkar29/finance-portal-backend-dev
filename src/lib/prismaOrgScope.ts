import { Prisma, PrismaClient } from "@prisma/client";
import { getCurrentOrganizationId } from "./orgContext";

// Every Prisma model that carries an organizationId column, taken directly from prisma/schema.prisma.
export const ORG_SCOPED_MODELS = new Set([
  "Company",
  "OrganizationMembership",
  "RefreshToken",
  "User",
  "DashboardLayout",
  "FileUpload",
  "AuditLog",
  "Activity",
  "Deal",
  "Project",
  "DealActivity",
  "Revenue",
  "Expense",
  "FinanceExpense",
  "Campaign",
  "MarketingSpend",
  "Inventory",
  "ChatSession",
  "Invoice",
  "Lead",
  "Reminder",
  "LeadFollowUp",
  "LeadAssignmentRule",
  "LeadAssignmentHistory",
  "SavedFilter",
  "Employee",
  "Shift",
  "Contact",
  "Client",
  "Task",
  "Note",
  "UserSetting",
  "Email",
  "EmailAccount",
  "EmailTemplate",
  "WhatsAppTemplate",
  "CampaignTemplate",
  "ScheduledEmail",
  "WhatsAppConversation",
  "Call",
  "Meeting",
  "TeamMessage",
  "TeamMessageReaction",
  "TeamMessageRead",
  "KnowledgeCategory",
  "Knowledge",
  "AutomationWorkflow",
  "LeadImportJob",
  "LeadSignal",
  "OrgScoringConfig",
  "ScoreDimension",
  "LeadScoreSnapshot",
  "Notification",
  "AnalysisSession",
]);

const SCOPED_OPERATIONS = new Set([
  "findMany",
  "findFirst",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
]);

export function applyOrgScopeMiddleware(client: PrismaClient): void {
  client.$use(async (params: Prisma.MiddlewareParams, next) => {
    if (
      params.model &&
      ORG_SCOPED_MODELS.has(params.model) &&
      SCOPED_OPERATIONS.has(params.action)
    ) {
      const organizationId = getCurrentOrganizationId();

      if (organizationId) {
        const args = (params.args ?? {}) as { where?: Record<string, unknown> };
        const where = args.where;

        const alreadyScoped =
          where && Object.prototype.hasOwnProperty.call(where, "organizationId");

        if (!alreadyScoped) {
          args.where = { ...(where ?? {}), organizationId };
          params.args = args;
        }
      }
    }

    return next(params);
  });
}
