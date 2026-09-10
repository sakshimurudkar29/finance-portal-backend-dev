import { AgentRegistryService } from './agentRegistry.service';
import { AgentPermissionLevel, AgentStatus } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface AgentExecutionRequest {
  agentId: string;
  toolName?: string;
  action: string;
  parameters?: Record<string, any>;
  context?: Record<string, any>;
  organizationId?: string | null;
  userId?: string | null;
}

export interface AgentExecutionResponse {
  agentId: string;
  agentName: string;
  status: 'SUCCESS' | 'SUGGESTION_ONLY' | 'APPROVAL_REQUIRED' | 'BLOCKED';
  permissionLevel: AgentPermissionLevel;
  riskTier: string;
  action: string;
  output?: any;
  suggestion?: any;
  approvalDetails?: {
    required: boolean;
    reason: string;
    impact: string;
    evidence: any;
    expiresInSeconds: number;
  };
  executionDetails?: {
    executedAt: string;
    modelUsed?: string;
    toolUsed?: string;
  };
  error?: string;
}

export class AgentExecutionService {
  static async execute(req: AgentExecutionRequest): Promise<AgentExecutionResponse> {
    const agent = await AgentRegistryService.getAgentById(req.agentId);

    if (agent.status !== AgentStatus.ACTIVE) {
      return {
        agentId: agent.id,
        agentName: agent.name,
        status: 'BLOCKED',
        permissionLevel: agent.permissionLevel,
        riskTier: agent.riskTier,
        action: req.action,
        error: `Agent '${agent.name}' is currently ${agent.status} and cannot execute actions.`,
      };
    }

    // Validate Tool Permission if toolName is provided
    if (req.toolName && agent.allowedTools.length > 0 && !agent.allowedTools.includes(req.toolName) && !agent.allowedTools.includes('*')) {
      return {
        agentId: agent.id,
        agentName: agent.name,
        status: 'BLOCKED',
        permissionLevel: agent.permissionLevel,
        riskTier: agent.riskTier,
        action: req.action,
        error: `Tool '${req.toolName}' is not allowed for Agent '${agent.name}'. Allowed tools: ${agent.allowedTools.join(', ')}`,
      };
    }

    const modelPolicy = (agent.modelPolicy as any) || {};
    const modelUsed = modelPolicy.model || 'gemini-2.5-pro';
    const timestamp = new Date().toISOString();

    // Enforce 5 Server-Side Permission Levels
    switch (agent.permissionLevel) {
      case AgentPermissionLevel.READ_ONLY: {
        // Read-only agents can only perform query / read actions
        const isReadAction = ['read', 'query', 'fetch', 'search', 'extract'].some((kw) =>
          req.action.toLowerCase().includes(kw)
        );

        if (!isReadAction) {
          return {
            agentId: agent.id,
            agentName: agent.name,
            status: 'BLOCKED',
            permissionLevel: agent.permissionLevel,
            riskTier: agent.riskTier,
            action: req.action,
            error: `Agent '${agent.name}' is configured as READ_ONLY. Write/mutative action '${req.action}' is blocked server-side.`,
          };
        }

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUCCESS',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          output: {
            result: `Read execution simulated successfully for action '${req.action}'.`,
            data: req.parameters || {},
          },
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
          },
        };
      }

      case AgentPermissionLevel.SUGGEST: {
        // Suggest permission generates structured suggestion only (no direct mutation)
        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUGGESTION_ONLY',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          suggestion: {
            proposedAction: req.action,
            toolName: req.toolName,
            proposedParameters: req.parameters,
            reasoning: `Agent '${agent.name}' is set to SUGGEST mode. Proposal generated for user/admin review.`,
          },
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
          },
        };
      }

      case AgentPermissionLevel.EXECUTE_WITH_APPROVAL: {
        // Requires human approval before running action
        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'APPROVAL_REQUIRED',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          approvalDetails: {
            required: true,
            reason: `Agent permission level is EXECUTE_WITH_APPROVAL. Action '${req.action}' requires explicit approval.`,
            impact: `Will execute action '${req.action}' with parameters: ${JSON.stringify(req.parameters || {})}`,
            evidence: {
              context: req.context || {},
              agentPurpose: agent.purpose,
            },
            expiresInSeconds: 86400,
          },
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
          },
        };
      }

      case AgentPermissionLevel.EXECUTE_WITHIN_LIMITS: {
        // Execute directly if within defined limits, otherwise ask for approval
        const limitExceeded = req.parameters?.requiresApproval === true;
        if (limitExceeded) {
          return {
            agentId: agent.id,
            agentName: agent.name,
            status: 'APPROVAL_REQUIRED',
            permissionLevel: agent.permissionLevel,
            riskTier: agent.riskTier,
            action: req.action,
            approvalDetails: {
              required: true,
              reason: `Action '${req.action}' exceeds EXECUTE_WITHIN_LIMITS safety threshold.`,
              impact: `Threshold exceeded for request parameters.`,
              evidence: { parameters: req.parameters },
              expiresInSeconds: 86400,
            },
            executionDetails: {
              executedAt: timestamp,
              modelUsed,
              toolUsed: req.toolName,
            },
          };
        }

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUCCESS',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          output: {
            result: `Action '${req.action}' executed within configured safety limits.`,
            parameters: req.parameters || {},
          },
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
          },
        };
      }

      case AgentPermissionLevel.AUTONOMOUS: {
        // Autonomous direct execution
        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUCCESS',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          output: {
            result: `Autonomous execution completed for action '${req.action}'.`,
            parameters: req.parameters || {},
          },
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
          },
        };
      }

      default:
        throw new AppError(ErrorCode.INTERNAL_ERROR, `Unknown permission level '${agent.permissionLevel}'`, 500);
    }
  }
}
