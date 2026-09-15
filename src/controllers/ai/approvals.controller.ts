import { Request, Response, NextFunction } from 'express';
import { AgentApprovalService } from '../../services/ai/agentApproval.service';
import { ApprovalStatus } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export class ApprovalsController {
  static async listApprovals(req: Request, res: Response, next: NextFunction) {
    try {
      const organizationId = req.user?.organizationId || (req.query.organizationId as string);
      const agentId = req.query.agentId as string;
      const status = req.query.status as ApprovalStatus;
      const search = req.query.search as string;

      const requests = await AgentApprovalService.listApprovals({
        organizationId: organizationId || undefined,
        agentId,
        status,
        search,
      });

      return res.status(200).json({
        success: true,
        count: requests.length,
        data: requests,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async getApproval(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const request = await AgentApprovalService.getApprovalById(id);

      return res.status(200).json({
        success: true,
        data: request,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async decideApproval(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { decision, rejectionReason } = req.body;

      if (!decision || !['APPROVED', 'REJECTED'].includes(decision)) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Field "decision" must be "APPROVED" or "REJECTED".', 400);
      }

      const decidedById = req.user?.userId || null;
      const updated = await AgentApprovalService.decideApproval(id, decision, decidedById, rejectionReason);

      return res.status(200).json({
        success: true,
        data: updated,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async executeApproval(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const executedById = req.user?.userId || null;
      const executed = await AgentApprovalService.executeApproval(id, executedById);

      return res.status(200).json({
        success: true,
        data: executed,
      });
    } catch (err) {
      return next(err);
    }
  }
}
