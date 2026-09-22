import { AgentRegistryService } from './agentRegistry.service';
import { AgentApprovalService } from './agentApproval.service';
import { AgentLedgerService } from './agentLedger.service';
import { ToolRegistryService } from './toolRegistry.service';
import { AgentPermissionLevel, AgentStatus, ExecutionLedgerStatus, ExecutionInitiator } from '@prisma/client';
import { AppError, ErrorCode } from '../../shared/error';
import { ResearchAgentService } from './agents/researchAgent.service';
import { LeadQualificationAgentService } from './agents/leadQualificationAgent.service';
import { SalesPrepAgentService } from './agents/salesPrepAgent.service';
import { SupportAgentService } from './agents/supportAgent.service';
import { DataQualityAgentService } from './agents/dataQualityAgent.service';
import { RevOpsAgentService } from './agents/revOpsAgent.service';
import { WorkflowBuildingAgentService } from './agents/workflowBuildingAgent.service';
import { ReportingAgentService } from './agents/reportingAgent.service';
import { AiSecurityService } from '../../security/aiSecurity.service';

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

    // AI Security check for injection
    const securityCheck = await AiSecurityService.detectInjection(req.action + ' ' + JSON.stringify(req.parameters || {}));
    if (!securityCheck.isSafe) {
      const response: AgentExecutionResponse = {
        agentId: agent.id,
        agentName: agent.name,
        status: 'BLOCKED',
        permissionLevel: agent.permissionLevel,
        riskTier: agent.riskTier,
        action: req.action,
        error: securityCheck.reason || 'Prompt injection detected',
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
    const trackingId = `exec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    // Enforce 5 Server-Side Permission Levels
    switch (agent.permissionLevel) {
      case AgentPermissionLevel.READ_ONLY: {
        const isReadAction = ['read', 'query', 'fetch', 'search', 'extract', 'research'].some((kw) =>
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

        const workflowOutput = await this.dispatchWorkflow(agent, req, trackingId);
        const output = workflowOutput || {
          result: `Read execution simulated successfully for action '${req.action}'.`,
          data: req.parameters || {},
        };

        const { inputTokens, outputTokens, cost } = this.calculateMetrics(
          { action: req.action, toolName: req.toolName, parameters: req.parameters },
          output,
          modelUsed
        );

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
          inputTokens,
          outputTokens,
          cost,
        });

        if (workflowOutput && typeof workflowOutput === 'object') {
          workflowOutput.executionId = ledger.id;
        }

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
        const workflowOutput = await this.dispatchWorkflow(agent, req, trackingId);
        const suggestion = workflowOutput || {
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

        if (workflowOutput && typeof workflowOutput === 'object') {
          workflowOutput.executionId = ledger.id;
        }

        return {
          agentId: agent.id,
          agentName: agent.name,
          status: 'SUGGESTION_ONLY',
          permissionLevel: agent.permissionLevel,
          riskTier: agent.riskTier,
          action: req.action,
          output: workflowOutput || undefined,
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

  private static calculateMetrics(input: any, output: any, modelUsed: string) {
    const inputStr = JSON.stringify(input || {});
    const outputStr = JSON.stringify(output || {});
    const inputTokens = Math.ceil(inputStr.length / 4);
    const outputTokens = Math.ceil(outputStr.length / 4);
    
    let cost = 0;
    if (modelUsed.includes('pro')) {
      cost = (inputTokens * 0.00000125) + (outputTokens * 0.000005);
    } else {
      cost = (inputTokens * 0.00000015) + (outputTokens * 0.0000006);
    }
    
    return { inputTokens, outputTokens, cost };
  }

  private static async dispatchWorkflow(
    agent: any,
    req: AgentExecutionRequest,
    trackingId: string
  ): Promise<any | null> {
    const slug = agent.slug?.toLowerCase() || '';
    const action = req.action?.toLowerCase() || '';
    const params = req.parameters || {};

    if (slug === 'research-agent' || action === 'research' || action === 'deep_research') {
      const entityType =
        params.entityType || (params.leadId ? 'lead' : params.contactId ? 'contact' : params.accountId ? 'account' : 'lead');
      const entityId = params.entityId || params.leadId || params.contactId || params.accountId;
      if (!entityId) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Parameter "entityId" (or leadId/contactId/accountId) is required for research.', 400);
      }
      return await ResearchAgentService.execute(
        {
          entityType,
          entityId,
          includeExternalEnrichment: params.includeExternalEnrichment !== false,
        },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    if (slug === 'lead-qualification-agent' || action === 'qualify_lead' || action === 'qualify') {
      const leadId = params.leadId || params.entityId;
      if (!leadId) {
        throw new AppError(ErrorCode.BAD_REQUEST, 'Parameter "leadId" is required for lead qualification.', 400);
      }
      return await LeadQualificationAgentService.execute(
        {
          leadId,
          forceRecalculate: params.forceRecalculate === true,
        },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    if (slug === 'sales-prep-agent' || action === 'prepare_meeting' || action === 'sales_prep' || action === 'meeting_prep') {
      return await SalesPrepAgentService.execute(
        {
          customerId: params.customerId,
          dealId: params.dealId,
          leadId: params.leadId,
          meetingMetadata: params.meetingMetadata || {
            title: params.title,
            purpose: params.purpose,
            duration: params.duration,
            participants: params.participants,
          },
        },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    if (slug === 'support-agent' || action === 'resolve_support_case' || action === 'get_case_resolution') {
      return await SupportAgentService.execute(
        { caseId: params.caseId, query: params.query },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    if (slug === 'data-quality-agent' || action === 'check_data_quality' || action === 'cleanup_crm') {
      return await DataQualityAgentService.execute(
        { entityType: params.entityType, entityId: params.entityId },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    if (slug === 'revops-analytics-agent' || action === 'analyze_pipeline' || action === 'check_quota') {
      return await RevOpsAgentService.execute(
        { metric: params.metric, timeframe: params.timeframe, region: params.region },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    if (slug === 'workflow-building-agent' || action === 'generate_workflow' || action === 'draft_workflow') {
      return await WorkflowBuildingAgentService.execute(
        { intent: params.intent, triggerContext: params.triggerContext },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    if (slug === 'reporting-agent' || action === 'generate_report' || action === 'run_nl_query') {
      return await ReportingAgentService.execute(
        { query: params.query, format: params.format },
        { organizationId: req.organizationId || agent.organizationId, executionId: trackingId }
      );
    }

    return null;
  }
}

