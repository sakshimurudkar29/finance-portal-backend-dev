import { Request, Response, NextFunction } from 'express';
import { AgentRegistryService } from '../../services/ai/agentRegistry.service';
import { AgentExecutionService } from '../../services/ai/agentExecution.service';
import { AgentOutcomeService } from '../../services/ai/agentOutcome.service';
import { AgentRiskTier, AgentPermissionLevel, AgentStatus } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export class AgentsController {
  static async listAgents(req: Request, res: Response, next: NextFunction) {
    try {
      const organizationId = req.user?.organizationId;
      const riskTier = req.query.riskTier as AgentRiskTier;
      const permissionLevel = req.query.permissionLevel as AgentPermissionLevel;
      const status = req.query.status as AgentStatus;
      const search = req.query.search as string;

      const agents = await AgentRegistryService.listAgents({
        organizationId: organizationId || undefined,
        riskTier,
        permissionLevel,
        status,
        search,
      });

      return res.status(200).json({
        success: true,
        count: agents.length,
        data: agents,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async getAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const agent = await AgentRegistryService.getAgentById(id);

      return res.status(200).json({
        success: true,
        data: agent,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async createAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const {
        name,
        slug,
        purpose,
        riskTier,
        permissionLevel,
        status,
        allowedTools,
        dataScope,
        modelPolicy,
        memoryPolicy,
        initialVersion,
        changelog,
        policies,
        permissions,
      } = req.body;

      if (!name || !purpose) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Fields "name" and "purpose" are required.', 400);
      }

      const organizationId = req.user?.organizationId || null;
      const createdById = req.user?.userId || null;

      const agent = await AgentRegistryService.createAgent({
        name,
        slug,
        purpose,
        riskTier,
        permissionLevel,
        status,
        allowedTools,
        dataScope,
        modelPolicy,
        memoryPolicy,
        organizationId,
        createdById,
        initialVersion,
        changelog,
        policies,
        permissions,
      });

      return res.status(201).json({
        success: true,
        data: agent,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async updateAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const {
        name,
        purpose,
        riskTier,
        permissionLevel,
        status,
        allowedTools,
        dataScope,
        modelPolicy,
        memoryPolicy,
        createVersionSnapshot,
        versionNumber,
        changelog,
      } = req.body;

      const updated = await AgentRegistryService.updateAgent(id, {
        name,
        purpose,
        riskTier,
        permissionLevel,
        status,
        allowedTools,
        dataScope,
        modelPolicy,
        memoryPolicy,
        createVersionSnapshot,
        versionNumber,
        changelog,
        updatedById: req.user?.userId || null,
      });

      return res.status(200).json({
        success: true,
        data: updated,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async createVersion(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const { version, changelog, modelPolicy, memoryPolicy, allowedTools, dataScope, status } = req.body;

      if (!version) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Field "version" is required (e.g. "1.1.0").', 400);
      }

      const versionSnapshot = await AgentRegistryService.createAgentVersion(id, {
        version,
        changelog,
        modelPolicy,
        memoryPolicy,
        allowedTools,
        dataScope,
        status,
        createdById: req.user?.userId || null,
      });

      return res.status(201).json({
        success: true,
        data: versionSnapshot,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async listVersions(req: Request, res: Response, next: NextFunction) {
    try {
      const { id } = req.params;
      const versions = await AgentRegistryService.listAgentVersions(id);
      
      const role = req.user?.role;
      const isAuthorized = role === 'ADMIN' || role === 'DEVELOPER';

      const data = versions.map((v: any) => {
        if (isAuthorized) return v;
        const { modelPolicy, memoryPolicy, allowedTools, dataScope, ...safeMetadata } = v;
        return safeMetadata;
      });

      return res.status(200).json({
        success: true,
        count: data.length,
        data: data,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async promoteVersion(req: Request, res: Response, next: NextFunction) {
    try {
      const { id, versionId } = req.params;
      const promoted = await AgentRegistryService.promoteAgentVersion(id, versionId);

      return res.status(200).json({
        success: true,
        data: promoted,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async executeAgent(req: Request, res: Response, next: NextFunction) {
    try {
      const { agentId, toolName, action, parameters, context } = req.body;

      if (!agentId || !action) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Fields "agentId" and "action" are required for execution.', 400);
      }

      const organizationId = req.user?.organizationId || null;
      const userId = req.user?.userId || null;

      const result = await AgentExecutionService.execute({
        agentId,
        toolName,
        action,
        parameters,
        context,
        organizationId,
        userId,
      });

      if (!result) {
        throw new AppError(ErrorCode.NOT_FOUND, `Execution action '${action}' not mapped or returned undefined.`, 404);
      }

      const statusCode = result.status === 'BLOCKED' ? 403 : 200;

      return res.status(statusCode).json({
        success: result.status !== 'BLOCKED',
        data: result,
      });
    } catch (err) {
      return next(err);
    }
  }

  static async reportOutcome(req: Request, res: Response, next: NextFunction) {
    try {
      const { executionId } = req.params;
      const { outcomeType, metadata } = req.body;

      if (!outcomeType) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Field "outcomeType" is required.', 400);
      }

      const outcome = await AgentOutcomeService.recordOutcomeEvent({
        executionLedgerId: executionId,
        outcomeType,
        metadata,
      });

      return res.status(201).json({
        success: true,
        data: outcome,
      });
    } catch (err) {
      return next(err);
    }
  }
}
