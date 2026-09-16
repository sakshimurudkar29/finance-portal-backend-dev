import { prisma } from '../../lib/prisma';
import { MemoryScope } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface SaveMemoryInput {
  scope: MemoryScope;
  organizationId?: string | null;
  userId?: string | null;
  customerId?: string | null;
  agentId?: string | null;
  memoryKey: string;
  memoryValue: any;
  category?: string;
  retentionDays?: number;
}

export interface ListMemoryFilter {
  scope?: MemoryScope;
  organizationId?: string | null;
  userId?: string | null;
  customerId?: string | null;
  agentId?: string | null;
  category?: string;
  search?: string;
}

export class AgentMemoryService {
  static async saveMemory(input: SaveMemoryInput) {
    const retentionDays = input.retentionDays || 30;
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000);

    const memory = await prisma.agentMemory.create({
      data: {
        scope: input.scope,
        organizationId: input.organizationId || null,
        userId: input.userId || null,
        customerId: input.customerId || null,
        agentId: input.agentId || null,
        memoryKey: input.memoryKey,
        memoryValue: input.memoryValue,
        category: input.category || 'fact',
        retentionDays,
        expiresAt,
        isDeleted: false,
      },
    });

    return memory;
  }

  static async getMemories(filters: ListMemoryFilter = {}) {
    // Purge expired memories
    await prisma.agentMemory.updateMany({
      where: {
        isDeleted: false,
        expiresAt: { lt: new Date() },
      },
      data: {
        isDeleted: true,
      },
    });

    const where: any = { isDeleted: false };
    if (filters.scope) where.scope = filters.scope;
    if (filters.organizationId !== undefined) where.organizationId = filters.organizationId;
    if (filters.userId) where.userId = filters.userId;
    if (filters.customerId) where.customerId = filters.customerId;
    if (filters.agentId) where.agentId = filters.agentId;
    if (filters.category) where.category = filters.category;

    if (filters.search) {
      where.OR = [
        { memoryKey: { contains: filters.search, mode: 'insensitive' } },
        { category: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const memories = await prisma.agentMemory.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: {
        agent: { select: { id: true, name: true } },
        user: { select: { id: true, name: true, email: true } },
        customer: { select: { id: true, name: true, email: true } },
      },
    });

    return memories;
  }

  static async deleteMemory(id: string) {
    const memory = await prisma.agentMemory.findUnique({ where: { id } });
    if (!memory) {
      throw new AppError(ErrorCode.NOT_FOUND, `Memory entry '${id}' not found.`, 404);
    }

    return prisma.agentMemory.update({
      where: { id: memory.id },
      data: { isDeleted: true },
    });
  }

  static async updateRetentionPolicy(scope: MemoryScope, targetId: string, retentionDays: number) {
    if (retentionDays < 1) {
      throw new AppError(ErrorCode.BAD_REQUEST, 'Retention days must be at least 1 day.', 400);
    }

    const where: any = { scope, isDeleted: false };
    if (scope === MemoryScope.ORGANIZATION) where.organizationId = targetId;
    if (scope === MemoryScope.USER) where.userId = targetId;
    if (scope === MemoryScope.CUSTOMER) where.customerId = targetId;
    if (scope === MemoryScope.AGENT) where.agentId = targetId;

    const updated = await prisma.agentMemory.updateMany({
      where,
      data: {
        retentionDays,
      },
    });

    return {
      scope,
      targetId,
      retentionDays,
      updatedCount: updated.count,
    };
  }
}
