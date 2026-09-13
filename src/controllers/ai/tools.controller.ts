import { Request, Response, NextFunction } from 'express';
import { ToolRegistryService } from '../../services/ai/toolRegistry.service';
import { ToolCategory, AgentRiskTier, AgentPermissionLevel } from '@prisma/client';

export class ToolsController {
  static async listTools(req: Request, res: Response, next: NextFunction) {
    try {
      const category = req.query.category as ToolCategory;
      const riskTier = req.query.riskTier as AgentRiskTier;
      const search = req.query.search as string;

      const tools = await ToolRegistryService.listTools({ category, riskTier, search });

      return res.status(200).json({
        success: true,
        count: tools.length,
        data: tools,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async getTool(req: Request, res: Response, next: NextFunction) {
    try {
      const { name } = req.params;
      const tool = await ToolRegistryService.getToolByName(name);

      return res.status(200).json({
        success: true,
        data: tool,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async setToolPolicy(req: Request, res: Response, next: NextFunction) {
    try {
      const { name } = req.params;
      const { agentId, permissionLevel, requireApproval, maxDailyExecutions, allowedActions, rules } = req.body;
      const organizationId = req.user?.organizationId || req.body.organizationId || null;

      const policy = await ToolRegistryService.setToolPolicy({
        toolIdOrName: name,
        agentId: agentId || null,
        organizationId,
        permissionLevel: permissionLevel as AgentPermissionLevel,
        requireApproval,
        maxDailyExecutions,
        allowedActions,
        rules,
      });

      return res.status(200).json({
        success: true,
        data: policy,
      });
    } catch (err) {
      return next(err);
    }
  }
}
