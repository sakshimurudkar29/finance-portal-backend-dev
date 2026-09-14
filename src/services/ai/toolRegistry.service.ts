import { prisma } from '../../lib/prisma';
import { ToolCategory, AgentRiskTier, AgentPermissionLevel } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface CreateToolDefinitionInput {
  name: string;
  displayName: string;
  category: ToolCategory;
  description: string;
  riskTier?: AgentRiskTier;
  isSensitive?: boolean;
  parametersSchema?: any;
  outputSchema?: any;
}

export interface SetToolPolicyInput {
  toolIdOrName: string;
  agentId?: string | null;
  organizationId?: string | null;
  permissionLevel?: AgentPermissionLevel;
  requireApproval?: boolean;
  maxDailyExecutions?: number | null;
  allowedActions?: string[];
  rules?: any;
}

export class ToolRegistryService {
  static async seedDefaultTools() {
    const defaultTools: CreateToolDefinitionInput[] = [
      {
        name: 'crm_read',
        displayName: 'CRM Read Tool',
        category: ToolCategory.CRM,
        description: 'Read customer profiles, leads, deals, contacts, and account details.',
        riskTier: AgentRiskTier.LOW,
        isSensitive: false,
        parametersSchema: { type: 'object', properties: { entity: { type: 'string' }, filter: { type: 'object' } } },
      },
      {
        name: 'crm_write',
        displayName: 'CRM Write & Update Tool',
        category: ToolCategory.CRM,
        description: 'Update lead stages, edit contact details, assign deal owners, and modify CRM records.',
        riskTier: AgentRiskTier.HIGH,
        isSensitive: true,
        parametersSchema: { type: 'object', properties: { entity: { type: 'string' }, id: { type: 'string' }, changes: { type: 'object' } } },
      },
      {
        name: 'email_send',
        displayName: 'Email Dispatch Tool',
        category: ToolCategory.COMMUNICATION,
        description: 'Compose and send emails to leads, customers, or team members.',
        riskTier: AgentRiskTier.HIGH,
        isSensitive: true,
        parametersSchema: { type: 'object', properties: { recipientEmail: { type: 'string' }, subject: { type: 'string' }, body: { type: 'string' } } },
      },
      {
        name: 'whatsapp_send',
        displayName: 'WhatsApp Messaging Tool',
        category: ToolCategory.COMMUNICATION,
        description: 'Send automated WhatsApp template messages and follow-up replies.',
        riskTier: AgentRiskTier.HIGH,
        isSensitive: true,
        parametersSchema: { type: 'object', properties: { recipientPhone: { type: 'string' }, templateId: { type: 'string' }, variables: { type: 'object' } } },
      },
      {
        name: 'calendar_manage',
        displayName: 'Calendar & Meeting Scheduler',
        category: ToolCategory.CALENDAR,
        description: 'Schedule, reschedule, or cancel customer demo calls and team meetings.',
        riskTier: AgentRiskTier.MEDIUM,
        isSensitive: false,
        parametersSchema: { type: 'object', properties: { title: { type: 'string' }, startTime: { type: 'string' }, durationMinutes: { type: 'number' } } },
      },
      {
        name: 'task_create',
        displayName: 'Task Management Tool',
        category: ToolCategory.TASKS,
        description: 'Create follow-up tasks, assign action items, and update task statuses.',
        riskTier: AgentRiskTier.LOW,
        isSensitive: false,
        parametersSchema: { type: 'object', properties: { title: { type: 'string' }, assigneeId: { type: 'string' }, dueDate: { type: 'string' } } },
      },
      {
        name: 'workflow_trigger',
        displayName: 'Workflow Engine Trigger',
        category: ToolCategory.WORKFLOWS,
        description: 'Trigger automated multi-step integration workflows and business process pipelines.',
        riskTier: AgentRiskTier.HIGH,
        isSensitive: true,
        parametersSchema: { type: 'object', properties: { workflowId: { type: 'string' }, triggerContext: { type: 'object' } } },
      },
      {
        name: 'report_generate',
        displayName: 'Analytics & Reporting Tool',
        category: ToolCategory.REPORTS,
        description: 'Generate sales conversion forecasts, pipeline health summaries, and team performance reports.',
        riskTier: AgentRiskTier.LOW,
        isSensitive: false,
        parametersSchema: { type: 'object', properties: { reportType: { type: 'string' }, dateRange: { type: 'object' } } },
      },
      {
        name: 'enrichment_lookup',
        displayName: 'External Data Enrichment Tool',
        category: ToolCategory.INTEGRATIONS,
        description: 'Enrich leads and companies with verified firmographics and contact details from approved external providers.',
        riskTier: AgentRiskTier.LOW,
        isSensitive: false,
        parametersSchema: { type: 'object', properties: { domain: { type: 'string' }, companyName: { type: 'string' }, email: { type: 'string' } } },
      },
      {
        name: 'customer360_read',
        displayName: 'Customer 360 & Timeline Tool',
        category: ToolCategory.CRM,
        description: 'Query unified Customer 360 profile, interaction timelines, and relationship graphs.',
        riskTier: AgentRiskTier.LOW,
        isSensitive: false,
        parametersSchema: { type: 'object', properties: { customerId: { type: 'string' }, includeTimeline: { type: 'boolean' } } },
      },
      {
        name: 'notes_read',
        displayName: 'CRM Notes & History Tool',
        category: ToolCategory.CRM,
        description: 'Read internal team notes, qualification logs, and call recordings.',
        riskTier: AgentRiskTier.LOW,
        isSensitive: false,
        parametersSchema: { type: 'object', properties: { entityId: { type: 'string' }, entityType: { type: 'string' } } },
      },
    ];

    for (const tool of defaultTools) {
      await prisma.toolDefinition.upsert({
        where: { name: tool.name },
        update: {
          displayName: tool.displayName,
          category: tool.category,
          description: tool.description,
          riskTier: tool.riskTier,
          isSensitive: tool.isSensitive,
          parametersSchema: tool.parametersSchema,
        },
        create: {
          name: tool.name,
          displayName: tool.displayName,
          category: tool.category,
          description: tool.description,
          riskTier: tool.riskTier || AgentRiskTier.MEDIUM,
          isSensitive: tool.isSensitive ?? false,
          parametersSchema: tool.parametersSchema || {},
        },
      });
    }

    return prisma.toolDefinition.findMany({ orderBy: { category: 'asc' } });
  }

  static async listTools(filters: { category?: ToolCategory; riskTier?: AgentRiskTier; search?: string } = {}) {
    const where: any = { isActive: true };
    if (filters.category) where.category = filters.category;
    if (filters.riskTier) where.riskTier = filters.riskTier;
    if (filters.search) {
      where.OR = [
        { name: { contains: filters.search, mode: 'insensitive' } },
        { displayName: { contains: filters.search, mode: 'insensitive' } },
        { description: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const tools = await prisma.toolDefinition.findMany({
      where,
      orderBy: { category: 'asc' },
      include: {
        policies: true,
      },
    });

    if (tools.length === 0) {
      return this.seedDefaultTools();
    }

    return tools;
  }

  static async getToolByName(name: string) {
    const tool = await prisma.toolDefinition.findFirst({
      where: { OR: [{ id: name }, { name }] },
      include: { policies: true },
    });

    if (!tool) {
      throw new AppError(ErrorCode.NOT_FOUND, `Tool '${name}' not found in tool registry.`, 404);
    }

    return tool;
  }

  static async setToolPolicy(input: SetToolPolicyInput) {
    const tool = await this.getToolByName(input.toolIdOrName);

    const policy = await prisma.toolPolicy.create({
      data: {
        toolId: tool.id,
        agentId: input.agentId || null,
        organizationId: input.organizationId || null,
        permissionLevel: input.permissionLevel || AgentPermissionLevel.SUGGEST,
        requireApproval: input.requireApproval ?? tool.isSensitive,
        maxDailyExecutions: input.maxDailyExecutions || null,
        allowedActions: input.allowedActions || ['*'],
        rules: input.rules || {},
      },
    });

    return policy;
  }

  static async validateToolCallPermission(agentId: string, toolName: string, action: string) {
    const tool = await this.getToolByName(toolName);
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });

    if (!agent) {
      throw new AppError(ErrorCode.NOT_FOUND, `Agent '${agentId}' not found.`, 404);
    }

    // Check agent tool scope
    const isAllowed = agent.allowedTools.includes(toolName) || agent.allowedTools.includes('*');
    if (!isAllowed) {
      return {
        authorized: false,
        requiresApproval: false,
        reason: `Tool '${toolName}' is not in Agent '${agent.name}' allowed tool list.`,
      };
    }

    // Check specific tool policy if defined
    const policy = await prisma.toolPolicy.findFirst({
      where: {
        toolId: tool.id,
        OR: [{ agentId: agent.id }, { agentId: null }],
      },
    });

    const requiresApproval = tool.isSensitive || policy?.requireApproval || agent.permissionLevel === AgentPermissionLevel.EXECUTE_WITH_APPROVAL;

    return {
      authorized: true,
      requiresApproval,
      tool,
      agent,
      reason: requiresApproval
        ? `Sensitive action '${action}' on tool '${toolName}' requires human approval.`
        : `Authorized to execute tool '${toolName}'.`,
    };
  }
}
