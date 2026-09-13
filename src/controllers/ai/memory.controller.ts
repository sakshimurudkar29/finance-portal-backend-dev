import { Request, Response, NextFunction } from 'express';
import { AgentMemoryService } from '../../services/ai/agentMemory.service';
import { MemoryScope } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export class MemoryController {
  static async listMemories(req: Request, res: Response, next: NextFunction) {
    try {
      const scope = req.query.scope as MemoryScope;
      const organizationId = req.user?.organizationId || (req.query.organizationId as string);
      const userId = req.query.userId as string;
      const customerId = req.query.customerId as string;
      const agentId = req.query.agentId as string;
      const category = req.query.category as string;
      const search = req.query.search as string;

      const memories = await AgentMemoryService.getMemories({
        scope,
        organizationId: organizationId || undefined,
        userId,
        customerId,
        agentId,
        category,
        search,
      });

      return res.status(200).json({
        success: true,
        count: memories.length,
        data: memories,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async createMemory(req: Request, res: Response, next: NextFunction) {
    try {
      const { scope, userId, customerId, agentId, memoryKey, memoryValue, category, retentionDays } = req.body;

      if (!scope || !memoryKey || memoryValue === undefined) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Fields "scope", "memoryKey", and "memoryValue" are required.', 400);
      }

      const organizationId = req.user?.organizationId || req.body.organizationId || null;

      const memory = await AgentMemoryService.saveMemory({
        scope: scope as MemoryScope,
        organizationId,
        userId: userId || req.user?.userId || null,
        customerId: customerId || null,
        agentId: agentId || null,
        memoryKey,
        memoryValue,
        category,
        retentionDays,
      });

      return res.status(201).json({
        success: true,
        data: memory,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async deleteMemory(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const deleted = await AgentMemoryService.deleteMemory(id);

      return res.status(200).json({
        success: true,
        data: deleted,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async updateRetention(req: Request, res: Response, next: NextFunction) {
    try {
      const { scope, targetId, retentionDays } = req.body;

      if (!scope || !targetId || !retentionDays) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Fields "scope", "targetId", and "retentionDays" are required.', 400);
      }

      const result = await AgentMemoryService.updateRetentionPolicy(scope as MemoryScope, targetId, retentionDays);

      return res.status(200).json({
        success: true,
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }
}
