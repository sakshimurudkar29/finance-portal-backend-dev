import { prisma } from '../../lib/prisma';
import { ApprovalStatus } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface CreateApprovalRequestInput {
  agentId: string;
  toolId?: string | null;
  toolName: string;
  action: string;
  actionPreview?: any;
  evidence?: any;
  impact?: string;
  expiresInSeconds?: number;
  requestedById?: string | null;
  organizationId?: string | null;
}

export interface ListApprovalsFilter {
  organizationId?: string | null;
  agentId?: string;
  status?: ApprovalStatus;
  search?: string;
}

export class AgentApprovalService {
  static async createApprovalRequest(input: CreateApprovalRequestInput) {
    const agent = await prisma.agent.findUnique({ where: { id: input.agentId } });
    if (!agent) {
      throw new AppError(ErrorCode.NOT_FOUND, `Agent '${input.agentId}' not found.`, 404);
    }

    const expiresInSeconds = input.expiresInSeconds || 86400; // 24 hours default
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000);

    const approvalRequest = await prisma.agentApprovalRequest.create({
      data: {
        agentId: agent.id,
        toolId: input.toolId || null,
        toolName: input.toolName,
        action: input.action,
        actionPreview: input.actionPreview || {
          targetTool: input.toolName,
          proposedAction: input.action,
        },
        evidence: input.evidence || {
          rationale: `Action requested by Agent '${agent.name}'`,
          agentPurpose: agent.purpose,
        },
        impact: input.impact || `Sensitive execution request for action '${input.action}' on tool '${input.toolName}'.`,
        status: ApprovalStatus.PENDING,
        requestedById: input.requestedById || null,
        expiresAt,
        organizationId: input.organizationId || agent.organizationId || null,
      },
      include: {
        agent: { select: { id: true, name: true, slug: true, riskTier: true, permissionLevel: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
      },
    });

    return approvalRequest;
  }

  static async listApprovals(filters: ListApprovalsFilter = {}) {
    // Auto-expire pending requests whose expiration date has passed
    await prisma.agentApprovalRequest.updateMany({
      where: {
        status: ApprovalStatus.PENDING,
        expiresAt: { lt: new Date() },
      },
      data: {
        status: ApprovalStatus.EXPIRED,
      },
    });

    const where: any = {};
    if (filters.organizationId !== undefined) where.organizationId = filters.organizationId;
    if (filters.agentId) where.agentId = filters.agentId;
    if (filters.status) where.status = filters.status;
    if (filters.search) {
      where.OR = [
        { toolName: { contains: filters.search, mode: 'insensitive' } },
        { action: { contains: filters.search, mode: 'insensitive' } },
        { impact: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const requests = await prisma.agentApprovalRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        agent: { select: { id: true, name: true, slug: true, riskTier: true, permissionLevel: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
        decidedBy: { select: { id: true, name: true, email: true } },
      },
    });

    return requests;
  }

  static async getApprovalById(id: string) {
    const request = await prisma.agentApprovalRequest.findUnique({
      where: { id },
      include: {
        agent: { select: { id: true, name: true, slug: true, riskTier: true, permissionLevel: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
        decidedBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (!request) {
      throw new AppError(ErrorCode.NOT_FOUND, `Approval request '${id}' not found.`, 404);
    }

    // Check if expired
    if (request.status === ApprovalStatus.PENDING && request.expiresAt < new Date()) {
      return prisma.agentApprovalRequest.update({
        where: { id: request.id },
        data: { status: ApprovalStatus.EXPIRED },
        include: {
          agent: { select: { id: true, name: true, slug: true, riskTier: true, permissionLevel: true } },
          requestedBy: { select: { id: true, name: true, email: true } },
          decidedBy: { select: { id: true, name: true, email: true } },
        },
      });
    }

    return request;
  }

  static async decideApproval(
    id: string,
    decision: 'APPROVED' | 'REJECTED',
    decidedById?: string | null,
    rejectionReason?: string
  ) {
    const request = await this.getApprovalById(id);

    if (request.status !== ApprovalStatus.PENDING) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        `Cannot decide approval request '${id}' because its status is already '${request.status}'.`,
        400
      );
    }

    if (request.expiresAt < new Date()) {
      await prisma.agentApprovalRequest.update({
        where: { id: request.id },
        data: { status: ApprovalStatus.EXPIRED },
      });
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        `Approval request '${id}' has expired and cannot be processed.`,
        400
      );
    }

    const newStatus = decision === 'APPROVED' ? ApprovalStatus.APPROVED : ApprovalStatus.REJECTED;

    const updated = await prisma.agentApprovalRequest.update({
      where: { id: request.id },
      data: {
        status: newStatus,
        decidedById: decidedById || null,
        decidedAt: new Date(),
        rejectionReason: decision === 'REJECTED' ? rejectionReason || 'Rejected by user/administrator' : null,
      },
      include: {
        agent: { select: { id: true, name: true, slug: true, riskTier: true, permissionLevel: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
        decidedBy: { select: { id: true, name: true, email: true } },
      },
    });

    return updated;
  }

  static async executeApproval(id: string, executedById?: string | null) {
    const request = await this.getApprovalById(id);

    if (request.status !== ApprovalStatus.APPROVED) {
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        `Cannot execute approval request '${id}' because its status is '${request.status}', expected 'APPROVED'.`,
        400
      );
    }

    if (request.expiresAt < new Date()) {
      await prisma.agentApprovalRequest.update({
        where: { id: request.id },
        data: { status: ApprovalStatus.EXPIRED },
      });
      throw new AppError(
        ErrorCode.BAD_REQUEST,
        `Approval request '${id}' has expired and cannot be executed.`,
        400
      );
    }

    // Here we would ideally integrate with the actual action execution logic (e.g. messaging, CRM updates)
    // For now, we update the state to EXECUTED.

    const updated = await prisma.agentApprovalRequest.update({
      where: { id: request.id },
      data: {
        status: ApprovalStatus.EXECUTED,
        updatedAt: new Date(),
      },
      include: {
        agent: { select: { id: true, name: true, slug: true, riskTier: true, permissionLevel: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
        decidedBy: { select: { id: true, name: true, email: true } },
      },
    });

    return updated;
  }
}
