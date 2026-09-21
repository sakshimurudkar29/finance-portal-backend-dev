import { prisma } from '../../lib/prisma';
import { ExecutionInitiator, ExecutionLedgerStatus } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface RecordExecutionInput {
  agentId: string;
  agentVersion?: string;
  initiatorType?: ExecutionInitiator;
  initiatorUserId?: string | null;
  organizationId?: string | null;
  modelUsed?: string;
  promptInput?: any;
  executionPlan?: any;
  toolCalls?: any[];
  outputResult?: any;
  approvalRequestId?: string | null;
  status: ExecutionLedgerStatus;
  errorMessage?: string;
  durationMs?: number;
  cost?: number;
  inputTokens?: number;
  outputTokens?: number;
}

export interface ListLedgerFilter {
  organizationId?: string | null;
  agentId?: string;
  status?: ExecutionLedgerStatus;
  initiatorType?: ExecutionInitiator;
  initiatorUserId?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export class AgentLedgerService {
  static async recordExecution(input: RecordExecutionInput) {
    const agent = await prisma.agent.findUnique({ where: { id: input.agentId } });
    if (!agent) {
      throw new AppError(ErrorCode.NOT_FOUND, `Agent '${input.agentId}' not found.`, 404);
    }

    const ledger = await prisma.agentExecutionLedger.create({
      data: {
        agentId: agent.id,
        agentVersion: input.agentVersion || '1.0.0',
        initiatorType: input.initiatorType || ExecutionInitiator.USER,
        initiatorUserId: input.initiatorUserId || null,
        organizationId: input.organizationId || agent.organizationId || null,
        modelUsed: input.modelUsed || 'gemini-2.5-pro',
        promptInput: input.promptInput || {},
        executionPlan: input.executionPlan || [],
        toolCalls: input.toolCalls || [],
        outputResult: input.outputResult || {},
        approvalRequestId: input.approvalRequestId || null,
        status: input.status,
        errorMessage: input.errorMessage || null,
        durationMs: input.durationMs || null,
        cost: input.cost || null,
        inputTokens: input.inputTokens || null,
        outputTokens: input.outputTokens || null,
      },
      include: {
        agent: { select: { id: true, name: true, slug: true, riskTier: true } },
        initiatorUser: { select: { id: true, name: true, email: true } },
        approvalRequest: true,
      },
    });

    return ledger;
  }

  static async listLedger(filters: ListLedgerFilter = {}) {
    const where: any = {};
    if (filters.organizationId !== undefined) where.organizationId = filters.organizationId;
    if (filters.agentId) where.agentId = filters.agentId;
    if (filters.status) where.status = filters.status;
    if (filters.initiatorType) where.initiatorType = filters.initiatorType;
    if (filters.initiatorUserId) where.initiatorUserId = filters.initiatorUserId;

    if (filters.search) {
      where.OR = [
        { modelUsed: { contains: filters.search, mode: 'insensitive' } },
        { errorMessage: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const limit = filters.limit || 50;
    const offset = filters.offset || 0;

    const [total, records] = await Promise.all([
      prisma.agentExecutionLedger.count({ where }),
      prisma.agentExecutionLedger.findMany({
        where,
        take: limit,
        skip: offset,
        orderBy: { executedAt: 'desc' },
        include: {
          agent: { select: { id: true, name: true, slug: true, riskTier: true } },
          initiatorUser: { select: { id: true, name: true, email: true } },
          approvalRequest: { select: { id: true, status: true, action: true, toolName: true } },
        },
      }),
    ]);

    return {
      total,
      limit,
      offset,
      data: records,
    };
  }

  static async getLedgerById(id: string) {
    const record = await prisma.agentExecutionLedger.findUnique({
      where: { id },
      include: {
        agent: { select: { id: true, name: true, slug: true, riskTier: true, permissionLevel: true } },
        initiatorUser: { select: { id: true, name: true, email: true } },
        approvalRequest: true,
      },
    });

    if (!record) {
      throw new AppError(ErrorCode.NOT_FOUND, `Execution ledger record '${id}' not found.`, 404);
    }

    return record;
  }
}
