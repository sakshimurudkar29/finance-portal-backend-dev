import { Request, Response, NextFunction } from 'express';
import { AgentLedgerService } from '../../services/ai/agentLedger.service';
import { ExecutionLedgerStatus, ExecutionInitiator } from '@prisma/client';

export class LedgerController {
  static async listLedger(req: Request, res: Response, next: NextFunction) {
    try {
      const organizationId = req.user?.organizationId || (req.query.organizationId as string);
      const agentId = req.query.agentId as string;
      const status = req.query.status as ExecutionLedgerStatus;
      const initiatorType = req.query.initiatorType as ExecutionInitiator;
      const initiatorUserId = req.query.initiatorUserId as string;
      const search = req.query.search as string;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
      const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;

      const result = await AgentLedgerService.listLedger({
        organizationId: organizationId || undefined,
        agentId,
        status,
        initiatorType,
        initiatorUserId,
        search,
        limit,
        offset,
      });

      return res.status(200).json({
        success: true,
        total: result.total,
        limit: result.limit,
        offset: result.offset,
        data: result.data,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async getLedger(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const record = await AgentLedgerService.getLedgerById(id);

      return res.status(200).json({
        success: true,
        data: record,
      });
    } catch (err) {
      return next(err);
    }
  }
}
