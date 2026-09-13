import { AgentRegistryService } from './agentRegistry.service';
import { AgentApprovalService } from './agentApproval.service';
import { AgentLedgerService } from './agentLedger.service';
import { ToolRegistryService } from './toolRegistry.service';
import { AgentPermissionLevel, AgentStatus, ExecutionLedgerStatus, ExecutionInitiator } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';

export interface AgentExecutionRequest {
  agentId: string;
  toolName?: string;
  action: string;
  parameters?: Record<string, any>;
  context?: Record<string, any>;
  organizationId?: string | null;
  userId?: string | null;
  initiatorType?: ExecutionInitiator;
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
  approvalRequestId?: string;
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
    ledgerId?: string;
  };
  error?: string;
}

export class AgentExecutionService {
  static async execute(req: AgentExecutionRequest): Promise<AgentExecutionResponse> {
    const startTime = Date.now();
    const agent = await AgentRegistryService.getAgentById(req.agentId);

    if (agent.status !== AgentStatus.ACTIVE) {
      const response: AgentExecutionResponse = {
        agentId: agent.id,
        agentName: agent.name,
        status: 'BLOCKED',
        permissionLevel: agent.permissionLevel,
        riskTier: agent.riskTier,
        action: req.action,
        error: `Agent '${agent.name}' is currently ${agent.status} and cannot execute actions.`,
      };

      await AgentLedgerService.recordExecution({
        agentId: agent.id,
        initiatorType: req.initiatorType || ExecutionInitiator.USER,
        initiatorUserId: req.userId || null,
        organizationId: req.organizationId || agent.organizationId || null,
        promptInput: { action: req.action, parameters: req.parameters, context: req.context },
        status: ExecutionLedgerStatus.BLOCKED,
        errorMessage: response.error,
        durationMs: Date.now() - startTime,
      });

      return response;
    }

    // Validate Tool Permission if toolName is provided
    if (req.toolName) {
      const validation = await ToolRegistryService.validateToolCallPermission(agent.id, req.toolName, req.action);
      if (!validation.authorized) {
        const response: AgentExecutionResponse = {
          agentId: agent.id,
          agentName: agent.name,
          status: 'BLOCKED',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          error: validation.reason,
        };

        await AgentLedgerService.recordExecution({
          agentId: agent.id,
          initiatorType: req.initiatorType || ExecutionInitiator.USER,
          initiatorUserId: req.userId || null,
          organizationId: req.organizationId || agent.organizationId || null,
          promptInput: { action: req.action, toolName: req.toolName, parameters: req.parameters },
          status: ExecutionLedgerStatus.BLOCKED,
          errorMessage: response.error,
          durationMs: Date.now() - startTime,
        });

        return response;
      }
    }

    const modelPolicy = (agent.modelPolicy as any) || {};
    const modelUsed = modelPolicy.model || 'gemini-2.5-pro';
    const timestamp = new Date().toISOString();

    // Enforce 5 Server-Side Permission Levels
    switch (agent.permissionLevel) {
      case AgentPermissionLevel.READ_ONLY: {
        const isReadAction = ['read', 'query', 'fetch', 'search', 'extract'].some((kw) =>
          req.action.toLowerCase().includes(kw)
        );

        if (!isReadAction) {
          const response: AgentExecutionResponse = {
            agentId: agent.id,
            agentName: agent.name,
            status: 'BLOCKED',
            permissionLevel: agent.permissionLevel,
            riskTier: agent.riskTier,
            action: req.action,
            error: `Agent '${agent.name}' is configured as READ_ONLY. Write/mutative action '${req.action}' is blocked server-side.`,
          };

          await AgentLedgerService.recordExecution({
            agentId: agent.id,
            initiatorType: req.initiatorType || ExecutionInitiator.USER,
            initiatorUserId: req.userId || null,
            organizationId: req.organizationId || agent.organizationId || null,
            modelUsed,
            promptInput: { action: req.action, toolName: req.toolName, parameters: req.parameters },
            status: ExecutionLedgerStatus.BLOCKED,
            errorMessage: response.error,
            durationMs: Date.now() - startTime,
          });

          return response;
        }

        const output = {
          result: `Read execution simulated successfully for action '${req.action}'.`,
          data: req.parameters || {},
        };

        const ledger = await AgentLedgerService.recordExecution({
          agentId: agent.id,
          initiatorType: req.initiatorType || ExecutionInitiator.USER,
          initiatorUserId: req.userId || null,
          organizationId: req.organizationId || agent.organizationId || null,
          modelUsed,
          promptInput: { action: req.action, toolName: req.toolName, parameters: req.parameters },
          toolCalls: req.toolName ? [{ toolName: req.toolName, action: req.action, status: 'SUCCESS' }] : [],
          outputResult: output,
          status: ExecutionLedgerStatus.SUCCESS,
          durationMs: Date.now() - startTime,
        });

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUCCESS',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          output,
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
            ledgerId: ledger.id,
          },
        };
      }

      case AgentPermissionLevel.SUGGEST: {
        const suggestion = {
          proposedAction: req.action,
          toolName: req.toolName,
          proposedParameters: req.parameters,
          reasoning: `Agent '${agent.name}' is set to SUGGEST mode. Proposal generated for user/admin review.`,
        };

        const ledger = await AgentLedgerService.recordExecution({
          agentId: agent.id,
          initiatorType: req.initiatorType || ExecutionInitiator.USER,
          initiatorUserId: req.userId || null,
          organizationId: req.organizationId || agent.organizationId || null,
          modelUsed,
          promptInput: { action: req.action, toolName: req.toolName, parameters: req.parameters },
          outputResult: { suggestion },
          status: ExecutionLedgerStatus.SUGGESTION_ONLY,
          durationMs: Date.now() - startTime,
        });

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUGGESTION_ONLY',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          suggestion,
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
            ledgerId: ledger.id,
          },
        };
      }

      case AgentPermissionLevel.EXECUTE_WITH_APPROVAL: {
        // Create Approval Request
        const approvalReq = await AgentApprovalService.createApprovalRequest({
          agentId: agent.id,
          toolName: req.toolName || 'generic_tool',
          action: req.action,
          actionPreview: {
            action: req.action,
            toolName: req.toolName,
            parameters: req.parameters || {},
          },
          evidence: {
            context: req.context || {},
            agentPurpose: agent.purpose,
          },
          impact: `Requires approval to execute action '${req.action}' on tool '${req.toolName || 'system'}'.`,
          expiresInSeconds: 86400,
          requestedById: req.userId || null,
          organizationId: req.organizationId || agent.organizationId || null,
        });

        const ledger = await AgentLedgerService.recordExecution({
          agentId: agent.id,
          initiatorType: req.initiatorType || ExecutionInitiator.USER,
          initiatorUserId: req.userId || null,
          organizationId: req.organizationId || agent.organizationId || null,
          modelUsed,
          promptInput: { action: req.action, toolName: req.toolName, parameters: req.parameters },
          approvalRequestId: approvalReq.id,
          status: ExecutionLedgerStatus.APPROVAL_REQUIRED,
          durationMs: Date.now() - startTime,
        });

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'APPROVAL_REQUIRED',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          approvalRequestId: approvalReq.id,
          approvalDetails: {
            required: true,
            reason: `Agent permission level is EXECUTE_WITH_APPROVAL. Action '${req.action}' requires explicit approval.`,
            impact: approvalReq.impact,
            evidence: approvalReq.evidence,
            expiresInSeconds: 86400,
          },
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
            ledgerId: ledger.id,
          },
        };
      }

      case AgentPermissionLevel.EXECUTE_WITHIN_LIMITS: {
        const limitExceeded = req.parameters?.requiresApproval === true;
        if (limitExceeded) {
          const approvalReq = await AgentApprovalService.createApprovalRequest({
            agentId: agent.id,
            toolName: req.toolName || 'generic_tool',
            action: req.action,
            actionPreview: { action: req.action, parameters: req.parameters },
            impact: `Action '${req.action}' exceeds EXECUTE_WITHIN_LIMITS safety threshold.`,
            requestedById: req.userId || null,
            organizationId: req.organizationId || agent.organizationId || null,
          });

          const ledger = await AgentLedgerService.recordExecution({
            agentId: agent.id,
            initiatorType: req.initiatorType || ExecutionInitiator.USER,
            initiatorUserId: req.userId || null,
            organizationId: req.organizationId || agent.organizationId || null,
            modelUsed,
            promptInput: { action: req.action, parameters: req.parameters },
            approvalRequestId: approvalReq.id,
            status: ExecutionLedgerStatus.APPROVAL_REQUIRED,
            durationMs: Date.now() - startTime,
          });

          return {
            agentId: agent.id,
            agentName: agent.name,
            status: 'APPROVAL_REQUIRED',
            permissionLevel: agent.permissionLevel,
            riskTier: agent.riskTier,
            action: req.action,
            approvalRequestId: approvalReq.id,
            approvalDetails: {
              required: true,
              reason: `Action '${req.action}' exceeds EXECUTE_WITHIN_LIMITS safety threshold.`,
              impact: approvalReq.impact,
              evidence: { parameters: req.parameters },
              expiresInSeconds: 86400,
            },
            executionDetails: {
              executedAt: timestamp,
              modelUsed,
              toolUsed: req.toolName,
              ledgerId: ledger.id,
            },
          };
        }

        const output = {
          result: `Action '${req.action}' executed within configured safety limits.`,
          parameters: req.parameters || {},
        };

        const ledger = await AgentLedgerService.recordExecution({
          agentId: agent.id,
          initiatorType: req.initiatorType || ExecutionInitiator.USER,
          initiatorUserId: req.userId || null,
          organizationId: req.organizationId || agent.organizationId || null,
          modelUsed,
          promptInput: { action: req.action, toolName: req.toolName, parameters: req.parameters },
          toolCalls: req.toolName ? [{ toolName: req.toolName, action: req.action, status: 'SUCCESS' }] : [],
          outputResult: output,
          status: ExecutionLedgerStatus.SUCCESS,
          durationMs: Date.now() - startTime,
        });

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUCCESS',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          output,
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
            ledgerId: ledger.id,
          },
        };
      }

      case AgentPermissionLevel.AUTONOMOUS: {
        const output = {
          result: `Autonomous execution completed for action '${req.action}'.`,
          parameters: req.parameters || {},
        };

        const ledger = await AgentLedgerService.recordExecution({
          agentId: agent.id,
          initiatorType: req.initiatorType || ExecutionInitiator.USER,
          initiatorUserId: req.userId || null,
          organizationId: req.organizationId || agent.organizationId || null,
          modelUsed,
          promptInput: { action: req.action, toolName: req.toolName, parameters: req.parameters },
          toolCalls: req.toolName ? [{ toolName: req.toolName, action: req.action, status: 'SUCCESS' }] : [],
          outputResult: output,
          status: ExecutionLedgerStatus.SUCCESS,
          durationMs: Date.now() - startTime,
        });

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUCCESS',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          output,
          executionDetails: {
            executedAt: timestamp,
            modelUsed,
            toolUsed: req.toolName,
            ledgerId: ledger.id,
          },
        };
      }

      default:
        throw new AppError(ErrorCode.INTERNAL_ERROR, `Unknown permission level '${agent.permissionLevel}'`, 500);
    }
  }
}
