import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AgentPermissionLevel, AgentStatus, Agent } from '@prisma/client';
import { AppError, ErrorCode } from '../shared/error';

declare global {
  namespace Express {
    interface Request {
      agent?: Agent;
    }
  }
}

const PERMISSION_HIERARCHY: Record<AgentPermissionLevel, number> = {
  READ_ONLY: 1,
  SUGGEST: 2,
  EXECUTE_WITH_APPROVAL: 3,
  EXECUTE_WITHIN_LIMITS: 4,
  AUTONOMOUS: 5,
};

export function requireAgentPermission(minLevel: AgentPermissionLevel) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const agentId = req.body?.agentId || req.params?.id || req.params?.agentId || req.headers['x-agent-id'];

      if (!agentId) {
        return next(
          new AppError(ErrorCode.BAD_REQUEST, 'Missing required agentId in request body, params, or header.', 400)
        );
      }

      const agent = await prisma.agent.findFirst({
        where: {
          OR: [{ id: String(agentId) }, { slug: String(agentId) }],
        },
      });

      if (!agent) {
        return next(
          new AppError(ErrorCode.NOT_FOUND, `Agent '${agentId}' not found in registry.`, 404)
        );
      }

      if (agent.status !== AgentStatus.ACTIVE) {
        return next(
          new AppError(
            ErrorCode.FORBIDDEN,
            `Agent '${agent.name}' is currently ${agent.status} and cannot perform this operation.`,
            403
          )
        );
      }

      const currentLevelRank = PERMISSION_HIERARCHY[agent.permissionLevel];
      const requiredLevelRank = PERMISSION_HIERARCHY[minLevel];

      if (currentLevelRank < requiredLevelRank) {
        return next(
          new AppError(
            ErrorCode.FORBIDDEN,
            `Agent '${agent.name}' has permission level '${agent.permissionLevel}', but minimum '${minLevel}' is required.`,
            403
          )
        );
      }

      req.agent = agent;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
