import { prisma } from '../../lib/prisma';
import {
  AgentRiskTier,
  AgentPermissionLevel,
  AgentStatus,
  AgentPolicyType,
  AgentVersionStatus,
  Prisma,
} from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface CreateAgentInput {
  name: string;
  slug?: string;
  purpose: string;
  riskTier?: AgentRiskTier;
  permissionLevel?: AgentPermissionLevel;
  status?: AgentStatus;
  allowedTools?: string[];
  dataScope?: any;
  modelPolicy?: any;
  memoryPolicy?: any;
  organizationId?: string | null;
  createdById?: string | null;
  initialVersion?: string;
  changelog?: string;
  policies?: Array<{
    name: string;
    policyType: AgentPolicyType;
    rules: any;
    isEnforced?: boolean;
  }>;
  permissions?: Array<{
    permissionLevel: AgentPermissionLevel;
    resource?: string;
    actions: string[];
    limits?: any;
  }>;
}

export interface UpdateAgentInput {
  name?: string;
  purpose?: string;
  riskTier?: AgentRiskTier;
  permissionLevel?: AgentPermissionLevel;
  status?: AgentStatus;
  allowedTools?: string[];
  dataScope?: any;
  modelPolicy?: any;
  memoryPolicy?: any;
  createVersionSnapshot?: boolean;
  versionNumber?: string;
  changelog?: string;
  updatedById?: string | null;
}

export interface ListAgentsFilter {
  organizationId?: string | null;
  riskTier?: AgentRiskTier;
  permissionLevel?: AgentPermissionLevel;
  status?: AgentStatus;
  search?: string;
}

export class AgentRegistryService {
  private static generateSlug(name: string): string {
    const base = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `${base}-${randomSuffix}`;
  }

  static async createAgent(input: CreateAgentInput) {
    const slug = input.slug ? input.slug.toLowerCase().trim() : this.generateSlug(input.name);

    // Check slug uniqueness
    const existing = await prisma.agent.findUnique({ where: { slug } });
    if (existing) {
      throw new AppError(ErrorCode.VALIDATION_ERROR, `Agent with slug '${slug}' already exists.`, 400);
    }

    const defaultModelPolicy = input.modelPolicy || {
      model: 'gemini-2.5-pro',
      temperature: 0.2,
      maxTokens: 4096,
      topP: 0.95,
    };

    const defaultMemoryPolicy = input.memoryPolicy || {
      maxHistoryMessages: 20,
      ttlSeconds: 86400,
      enableShortTermMemory: true,
      enableLongTermMemory: false,
    };

    const defaultDataScope = input.dataScope || ['crm:leads', 'crm:contacts', 'notes'];
    const allowedTools = input.allowedTools || ['crm_read', 'notes_read'];
    const permissionLevel = input.permissionLevel || AgentPermissionLevel.SUGGEST;
    const riskTier = input.riskTier || AgentRiskTier.MEDIUM;
    const initialVersion = input.initialVersion || '1.0.0';

    const agent = await prisma.agent.create({
      data: {
        name: input.name,
        slug,
        purpose: input.purpose,
        riskTier,
        permissionLevel,
        status: input.status || AgentStatus.ACTIVE,
        allowedTools,
        dataScope: defaultDataScope,
        modelPolicy: defaultModelPolicy,
        memoryPolicy: defaultMemoryPolicy,
        organizationId: input.organizationId || null,
        createdById: input.createdById || null,
        versions: {
          create: {
            version: initialVersion,
            changelog: input.changelog || 'Initial agent registration',
            modelPolicy: defaultModelPolicy,
            memoryPolicy: defaultMemoryPolicy,
            allowedTools,
            dataScope: defaultDataScope,
            status: AgentVersionStatus.DRAFT,
            createdById: input.createdById || null,
          },
        },
        permissions: input.permissions
          ? {
              create: input.permissions.map((p) => ({
                permissionLevel: p.permissionLevel,
                resource: p.resource || '*',
                actions: p.actions,
                limits: p.limits || null,
              })),
            }
          : {
              create: [
                {
                  permissionLevel,
                  resource: '*',
                  actions: ['read', 'suggest'],
                },
              ],
            },
        policies: input.policies
          ? {
              create: input.policies.map((pol) => ({
                name: pol.name,
                policyType: pol.policyType,
                rules: pol.rules,
                isEnforced: pol.isEnforced ?? true,
              })),
            }
          : {
              create: [
                {
                  name: 'Standard Safety & Data Scope Policy',
                  policyType: AgentPolicyType.SECURITY,
                  rules: { enforceOrgIsolation: true, blockDirectPromptBypass: true },
                  isEnforced: true,
                },
              ],
            },
      },
      include: {
        versions: true,
        permissions: true,
        policies: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    return agent;
  }

  static async getAgentById(idOrSlug: string) {
    const agent = await prisma.agent.findFirst({
      where: {
        OR: [{ id: idOrSlug }, { slug: idOrSlug }],
      },
      include: {
        versions: {
          orderBy: { createdAt: 'desc' },
        },
        permissions: true,
        policies: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (!agent) {
      throw new AppError(ErrorCode.NOT_FOUND, `Agent with ID or slug '${idOrSlug}' not found.`, 404);
    }

    return agent;
  }

  static async listAgents(filters: ListAgentsFilter = {}) {
    const where: Prisma.AgentWhereInput = {};

    if (filters.organizationId !== undefined) {
      where.organizationId = filters.organizationId;
    }

    if (filters.riskTier) {
      where.riskTier = filters.riskTier;
    }

    if (filters.permissionLevel) {
      where.permissionLevel = filters.permissionLevel;
    }

    if (filters.status) {
      where.status = filters.status;
    }

    if (filters.search) {
      where.OR = [
        { name: { contains: filters.search, mode: 'insensitive' } },
        { purpose: { contains: filters.search, mode: 'insensitive' } },
        { slug: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const agents = await prisma.agent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        versions: {
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
        permissions: true,
        policies: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    return agents;
  }

  static async updateAgent(id: string, input: UpdateAgentInput) {
    const agent = await this.getAgentById(id);

    const updatedAllowedTools = input.allowedTools || agent.allowedTools;
    const updatedDataScope = input.dataScope !== undefined ? input.dataScope : agent.dataScope;
    const updatedModelPolicy = input.modelPolicy !== undefined ? input.modelPolicy : agent.modelPolicy;
    const updatedMemoryPolicy = input.memoryPolicy !== undefined ? input.memoryPolicy : agent.memoryPolicy;

    const updated = await prisma.agent.update({
      where: { id: agent.id },
      data: {
        name: input.name ?? agent.name,
        purpose: input.purpose ?? agent.purpose,
        riskTier: input.riskTier ?? agent.riskTier,
        permissionLevel: input.permissionLevel ?? agent.permissionLevel,
        status: input.status ?? agent.status,
        allowedTools: updatedAllowedTools,
        dataScope: updatedDataScope,
        modelPolicy: updatedModelPolicy,
        memoryPolicy: updatedMemoryPolicy,
      },
      include: {
        versions: {
          orderBy: { createdAt: 'desc' },
        },
        permissions: true,
        policies: true,
      },
    });

    if (input.createVersionSnapshot) {
      const nextVersionNumber = input.versionNumber || `1.${agent.versions.length}.0`;
      await this.createAgentVersion(agent.id, {
        version: nextVersionNumber,
        changelog: input.changelog || 'Agent metadata update snapshot',
        modelPolicy: updatedModelPolicy,
        memoryPolicy: updatedMemoryPolicy,
        allowedTools: updatedAllowedTools,
        dataScope: updatedDataScope,
        createdById: input.updatedById || null,
      });
    }

    return this.getAgentById(agent.id);
  }

  static async createAgentVersion(
    agentId: string,
    data: {
      version: string;
      changelog?: string;
      modelPolicy?: any;
      memoryPolicy?: any;
      allowedTools?: string[];
      dataScope?: any;
      status?: AgentVersionStatus;
      createdById?: string | null;
    }
  ) {
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) {
      throw new AppError(ErrorCode.NOT_FOUND, `Agent '${agentId}' not found.`, 404);
    }

    const versionSnapshot = await prisma.agentVersion.create({
      data: {
        agentId: agent.id,
        version: data.version,
        changelog: data.changelog || null,
        modelPolicy: data.modelPolicy || agent.modelPolicy,
        memoryPolicy: data.memoryPolicy || agent.memoryPolicy,
        allowedTools: data.allowedTools || agent.allowedTools,
        dataScope: data.dataScope || agent.dataScope,
        status: data.status || AgentVersionStatus.DRAFT,
        createdById: data.createdById || null,
      },
    });

    return versionSnapshot;
  }

  static async listAgentVersions(agentId: string) {
    await this.getAgentById(agentId);
    return prisma.agentVersion.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async deleteAgent(id: string) {
    const agent = await this.getAgentById(id);
    return prisma.agent.update({
      where: { id: agent.id },
      data: { status: AgentStatus.DEPRECATED },
    });
  }

  static async promoteAgentVersion(agentId: string, versionId: string) {
    const version = await prisma.agentVersion.findFirst({
      where: { id: versionId, agentId }
    });
    if (!version) {
      throw new AppError(ErrorCode.NOT_FOUND, `Agent version '${versionId}' not found for agent '${agentId}'.`, 404);
    }
    
    // In a real scenario, check evaluationResults here to ensure offline regression gates passed.
    // For now, we update the state directly.
    return prisma.agentVersion.update({
      where: { id: version.id },
      data: { status: AgentVersionStatus.PUBLISHED }
    });
  }

  static async seedDay4Agents() {
    const agentsToSeed = [
      {
        slug: 'research-agent',
        name: 'Context & Account Research Agent',
        purpose: 'Researches accounts, contacts, and deals using CRM records and approved external enrichment sources.',
        riskTier: AgentRiskTier.LOW,
        permissionLevel: AgentPermissionLevel.READ_ONLY,
        allowedTools: ['crm_read', 'enrichment_lookup', 'notes_read'],
        dataScope: ['crm:leads', 'crm:contacts', 'crm:customers', 'crm:deals', 'crm:activities'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.1 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
      {
        slug: 'lead-qualification-agent',
        name: 'Intelligent Lead Qualification Agent',
        purpose: 'Qualifies inbound and outbound leads against Ideal Customer Profile (ICP), intent signals, engagement, and customer affinity.',
        riskTier: AgentRiskTier.LOW,
        permissionLevel: AgentPermissionLevel.SUGGEST,
        allowedTools: ['crm_read', 'notes_read'],
        dataScope: ['crm:leads', 'crm:signals', 'crm:activities', 'crm:qualifications'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.1 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
      {
        slug: 'sales-prep-agent',
        name: 'Sales Meeting Preparation & Account Planning Agent',
        purpose: 'Prepares sales reps before customer calls with pre-meeting briefings, stakeholder maps, talking points, and risk warnings.',
        riskTier: AgentRiskTier.MEDIUM,
        permissionLevel: AgentPermissionLevel.SUGGEST,
        allowedTools: ['crm_read', 'customer360_read', 'calendar_manage'],
        dataScope: ['crm:customers', 'crm:deals', 'crm:contacts', 'crm:activities', 'calendar:meetings'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.2 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
      {
        slug: 'follow-up-agent',
        name: 'Automated Follow-up Agent',
        purpose: 'Analyzes conversation history and drafts contextual messages. Only schedules/sends within policy.',
        riskTier: AgentRiskTier.HIGH,
        permissionLevel: AgentPermissionLevel.EXECUTE_WITH_APPROVAL,
        allowedTools: ['crm_read', 'messaging_send', 'calendar_manage'],
        dataScope: ['crm:deals', 'crm:contacts', 'crm:activities', 'calendar:meetings'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.3 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
      {
        slug: 'pipeline-inspection-agent',
        name: 'Pipeline Inspection Agent',
        purpose: 'Analyzes deal data for exceptions, stall risks, and missing information, then output structured proposed actions.',
        riskTier: AgentRiskTier.MEDIUM,
        permissionLevel: AgentPermissionLevel.SUGGEST,
        allowedTools: ['crm_read', 'crm_update'],
        dataScope: ['crm:deals', 'crm:activities'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.1 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
      {
        slug: 'forecasting-agent',
        name: 'Forecasting Agent',
        purpose: 'Interprets existing forecast models and pipeline data to provide insights and suggest quota-attainment strategies.',
        riskTier: AgentRiskTier.MEDIUM,
        permissionLevel: AgentPermissionLevel.READ_ONLY,
        allowedTools: ['crm_read', 'forecast_read'],
        dataScope: ['crm:deals', 'crm:revenue'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.1 },
        memoryPolicy: { enableShortTermMemory: false, ttlSeconds: 0 },
      },
      {
        slug: 'customer-success-agent',
        name: 'Customer Success Agent',
        purpose: 'Analyzes health scores, renewal dates, and usage risks. Must provide evidence for assessments.',
        riskTier: AgentRiskTier.MEDIUM,
        permissionLevel: AgentPermissionLevel.SUGGEST,
        allowedTools: ['crm_read', 'customer360_read'],
        dataScope: ['crm:customers', 'crm:deals', 'crm:activities'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.2 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
    ];

    const seededAgents = [];
    for (const def of agentsToSeed) {
      const existing = await prisma.agent.findUnique({ where: { slug: def.slug } });
      if (!existing) {
        const agent = await prisma.agent.create({
          data: {
            slug: def.slug,
            name: def.name,
            purpose: def.purpose,
            riskTier: def.riskTier,
            permissionLevel: def.permissionLevel,
            status: AgentStatus.ACTIVE,
            allowedTools: def.allowedTools,
            dataScope: def.dataScope,
            modelPolicy: def.modelPolicy,
            memoryPolicy: def.memoryPolicy,
            versions: {
              create: {
                version: '1.0.0',
                changelog: 'Initial production release for Day 4 core capabilities',
                allowedTools: def.allowedTools,
                dataScope: def.dataScope,
                modelPolicy: def.modelPolicy,
                memoryPolicy: def.memoryPolicy,
                status: AgentVersionStatus.PUBLISHED,
              },
            },
          },
        });
        seededAgents.push(agent);
      } else {
        seededAgents.push(existing);
      }
    }

    return seededAgents;
  }

  static async seedDay6Agents() {
    const agentsToSeed = [
      {
        slug: 'support-agent',
        name: 'Intelligent Support Agent',
        purpose: 'Resolves customer queries by retrieving knowledge base articles and historical case resolutions.',
        riskTier: AgentRiskTier.LOW,
        permissionLevel: AgentPermissionLevel.SUGGEST,
        allowedTools: ['knowledge_read', 'case_read', 'case_update'],
        dataScope: ['support:cases', 'knowledge:articles'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.1 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
      {
        slug: 'data-quality-agent',
        name: 'Data Quality & RevOps Agent',
        purpose: 'Detects duplicates, stale records, and missing fields in CRM data. Suggests cleanup workflows.',
        riskTier: AgentRiskTier.LOW,
        permissionLevel: AgentPermissionLevel.SUGGEST,
        allowedTools: ['crm_read', 'crm_update'],
        dataScope: ['crm:leads', 'crm:contacts', 'crm:accounts'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.1 },
        memoryPolicy: { enableShortTermMemory: false, ttlSeconds: 0 },
      },
      {
        slug: 'revops-analytics-agent',
        name: 'RevOps Analytics Agent',
        purpose: 'Analyzes pipeline coverage, leakage, and quota attainment. Returns structured analytical data.',
        riskTier: AgentRiskTier.MEDIUM,
        permissionLevel: AgentPermissionLevel.READ_ONLY,
        allowedTools: ['analytics_query', 'crm_read'],
        dataScope: ['crm:deals', 'crm:revenue', 'analytics:pipeline'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.2 },
        memoryPolicy: { enableShortTermMemory: false, ttlSeconds: 0 },
      },
      {
        slug: 'workflow-building-agent',
        name: 'Workflow Draft Generation Agent',
        purpose: 'Generates automated workflow schemas based on natural language descriptions. Requires approval to deploy.',
        riskTier: AgentRiskTier.HIGH,
        permissionLevel: AgentPermissionLevel.EXECUTE_WITH_APPROVAL,
        allowedTools: ['workflow_read', 'workflow_create_draft'],
        dataScope: ['system:workflows'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.2 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
      {
        slug: 'reporting-agent',
        name: 'Natural Language Reporting Agent',
        purpose: 'Translates natural language questions into structured data reports with drill-down capabilities.',
        riskTier: AgentRiskTier.LOW,
        permissionLevel: AgentPermissionLevel.READ_ONLY,
        allowedTools: ['analytics_query'],
        dataScope: ['analytics:all'],
        modelPolicy: { model: 'gemini-2.5-pro', temperature: 0.1 },
        memoryPolicy: { enableShortTermMemory: true, ttlSeconds: 86400 },
      },
    ];

    const seededAgents = [];
    for (const def of agentsToSeed) {
      const existing = await prisma.agent.findUnique({ where: { slug: def.slug } });
      if (!existing) {
        const agent = await prisma.agent.create({
          data: {
            slug: def.slug,
            name: def.name,
            purpose: def.purpose,
            riskTier: def.riskTier,
            permissionLevel: def.permissionLevel,
            status: AgentStatus.ACTIVE,
            allowedTools: def.allowedTools,
            dataScope: def.dataScope,
            modelPolicy: def.modelPolicy,
            memoryPolicy: def.memoryPolicy,
            versions: {
              create: {
                version: '1.0.0',
                changelog: 'Initial production release for Day 6 capabilities',
                allowedTools: def.allowedTools,
                dataScope: def.dataScope,
                modelPolicy: def.modelPolicy,
                memoryPolicy: def.memoryPolicy,
                status: AgentVersionStatus.PUBLISHED,
              },
            },
          },
        });
        seededAgents.push(agent);
      } else {
        seededAgents.push(existing);
      }
    }

    return seededAgents;
  }
}
