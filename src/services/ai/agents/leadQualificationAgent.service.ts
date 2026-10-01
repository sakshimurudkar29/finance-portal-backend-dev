import { prisma } from '../../../lib/prisma';
import { LeadQualificationService } from '../../lead/leadQualification.service';
import { AgentApprovalService } from '../agentApproval.service';
import {
  AgentEvidenceItem,
  AgentExecutionOutcomeStatus,
  AgentExecutionOutputPayload,
  AgentRecommendation,
  LeadQualificationAgentInput,
  LeadQualificationMetrics,
} from '../contracts/day4AgentContracts';
import { AppError, ErrorCode } from '../../../shared/error';
import { logger } from '../../../shared/logger';

export class LeadQualificationAgentService {
  private static qualificationService = new LeadQualificationService(prisma);

  public static async execute(
    input: LeadQualificationAgentInput,
    options: { organizationId?: string | null; executionId: string }
  ): Promise<AgentExecutionOutputPayload<LeadQualificationMetrics>> {
    const { leadId, forceRecalculate = false } = input;
    const orgId = options.organizationId;

    // 1. Locate Lead and verify organization
    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
      select: { id: true, name: true, company: true, organizationId: true, status: true, budget: true },
    });

    if (!lead) {
      throw new AppError(ErrorCode.NOT_FOUND, `Lead '${leadId}' not found for qualification.`, 404);
    }

    const resolvedOrgId = orgId || lead.organizationId;
    if (!resolvedOrgId) {
      throw new AppError(ErrorCode.BAD_REQUEST, `Organization ID could not be determined for lead '${leadId}'.`, 400);
    }

    // 2. Reuse existing Zyoris Lead Qualification Service (Strictly zero duplicate logic!)
    let qualResult: any;
    const warnings: string[] = [];

    try {
      qualResult = await this.qualificationService.qualifyLead(
        resolvedOrgId,
        lead.id,
        { forceRecalculate },
        undefined
      );
    } catch (err: any) {
      logger.error({ err, leadId }, 'LeadQualificationService execution error, attempting fallback evaluation');
      warnings.push(`Scoring engine notice: ${err.message || 'Error executing full qualification rules'}`);
      // Graceful fallback representation if lead has minimal data
      qualResult = {
        status: 'REVIEW_NEEDED',
        score: 40,
        fitScore: 40,
        intentScore: 30,
        engagementScore: 20,
        confidence: 0.5,
        intentLevel: 'LOW',
        factors: [],
        reasons: ['Qualification rules returned partial results. Manual review recommended.'],
        evidence: [],
      };
    }

    // 3. Map Evidence Items
    const evidence: AgentEvidenceItem[] = [];

    // Map existing evidence from the lead scoring engine
    if (Array.isArray(qualResult.evidence)) {
      for (const ev of qualResult.evidence) {
        evidence.push({
          id: `ev-qual-${ev.id || Math.random().toString(36).slice(2, 8)}`,
          type: ev.type === 'SIGNAL' ? 'SIGNAL' : ev.type === 'ACTIVITY' ? 'ACTIVITY' : 'CRM_RECORD',
          source: `LeadScoringEngine:${ev.type || 'EVIDENCE'}`,
          title: ev.summary ? ev.summary.slice(0, 60) : `Factor Evidence: ${ev.type}`,
          summary: ev.summary || 'Recorded lead qualification signal',
          timestamp: ev.timestamp ? new Date(ev.timestamp).toISOString() : new Date().toISOString(),
        });
      }
    }

    // Add baseline lead profile evidence
    evidence.push({
      id: `ev-lead-profile-${lead.id}`,
      type: 'CRM_RECORD',
      source: 'CRM:Lead',
      title: `Lead Record: ${lead.name}`,
      summary: `Current Stage: '${lead.status}'. Company: '${lead.company || 'Unspecified'}'. Budget: ${lead.budget ? '$' + lead.budget : 'Undisclosed'}.`,
      timestamp: new Date().toISOString(),
      metadata: { leadId: lead.id, status: lead.status },
    });

    const allEvidenceIds = evidence.map((e) => e.id);

    // 4. Generate Actionable Recommendations with Grounded Evidence
    const recommendations: AgentRecommendation[] = [];

    if (qualResult.status === 'QUALIFIED') {
      recommendations.push({
        id: 'rec-qual-1',
        title: 'Advance Lead to Sales Qualified (SQL)',
        reason: `Composite score is ${qualResult.score}/100 with high fit (${qualResult.fitScore}) and active engagement (${qualResult.engagementScore}).`,
        actionType: 'UPDATE_STAGE',
        suggestedAction: {
          toolName: 'crm_write',
          action: 'update_lead_status',
          parameters: { leadId: lead.id, status: 'QUALIFIED' },
        },
        evidenceIds: allEvidenceIds,
        priority: 'HIGH',
      });

      recommendations.push({
        id: 'rec-qual-2',
        title: 'Schedule Discovery Call',
        reason: `Intent level is '${qualResult.intentLevel}'. Lead matches ideal customer profile and shows active purchase interest.`,
        actionType: 'SCHEDULE_MEETING',
        suggestedAction: {
          toolName: 'calendar_manage',
          action: 'create_booking_link',
          parameters: { leadId: lead.id },
        },
        evidenceIds: allEvidenceIds,
        priority: 'MEDIUM',
      });
    } else if (qualResult.status === 'UNQUALIFIED') {
      recommendations.push({
        id: 'rec-qual-1',
        title: 'Enroll in Automated Nurturing Sequence',
        reason: `Composite score is ${qualResult.score}/100. Lack of engagement or ICP mismatch indicates lead is not ready for direct sales outreach.`,
        actionType: 'ENROLL_CAMPAIGN',
        evidenceIds: allEvidenceIds,
        priority: 'MEDIUM',
      });
    } else {
      recommendations.push({
        id: 'rec-qual-1',
        title: 'Perform Manual Data Enrichment / Review',
        reason: `Qualification status is REVIEW_NEEDED (score: ${qualResult.score}/100). Missing critical budget or stakeholder data required for definitive qualification.`,
        actionType: 'MANUAL_REVIEW',
        evidenceIds: allEvidenceIds,
        priority: 'HIGH',
      });
    }

    // Add factor-specific recommendations
    if (qualResult.factors && Array.isArray(qualResult.factors)) {
      for (const factor of qualResult.factors.slice(0, 2)) {
        if (factor.explanation) {
          recommendations.push({
            id: `rec-factor-${factor.factorId}`,
            title: `Factor Note: ${factor.name}`,
            reason: factor.explanation,
            evidenceIds: allEvidenceIds.slice(0, 2),
            priority: 'LOW',
          });
        }
      }
    }

    const normalizedConfidence =
      typeof qualResult.confidence === 'number'
        ? qualResult.confidence > 1
          ? qualResult.confidence / 100
          : qualResult.confidence
        : 0.85;

    const summary = `Lead '${lead.name}' evaluated as ${qualResult.status} (Score: ${qualResult.score}/100). Fit: ${qualResult.fitScore}, Intent: ${qualResult.intentScore} (${qualResult.intentLevel}), Engagement: ${qualResult.engagementScore}. Grounded on ${evidence.length} evidence references.`;

    let finalStatus: AgentExecutionOutcomeStatus = 'SUGGESTION_ONLY';
    let approvalId: string | undefined;

    if (qualResult.status === 'QUALIFIED') {
      const agent = await prisma.agent.findFirst({ where: { slug: 'lead-qualification-agent' } });
      if (agent) {
        const approvalReq = await AgentApprovalService.createApprovalRequest({
          agentId: agent.id,
          toolName: 'crm_write',
          action: 'update_lead_status',
          impact: `Automatically qualify lead '${lead.name}' based on high fit and intent scores.`,
          organizationId: resolvedOrgId,
        });
        finalStatus = 'APPROVAL_REQUIRED';
        approvalId = approvalReq.id;
      }
    }

    return {
      executionId: options.executionId,
      agentSlug: 'lead-qualification-agent',
      agentName: 'Intelligent Lead Qualification Agent',
      status: finalStatus,
      confidence: Math.round(normalizedConfidence * 100) / 100,
      summary,
      recommendations,
      evidence,
      metrics: {
        overallScore: qualResult.score,
        fitScore: qualResult.fitScore,
        intentScore: qualResult.intentScore,
        engagementScore: qualResult.engagementScore,
        customerAffinityScore: qualResult.customerAffinity?.matched ? 80 : 20,
        qualificationStatus: qualResult.status,
        intentLevel: qualResult.intentLevel,
      },
      details: {
        leadId: lead.id,
        factors: qualResult.factors || [],
        reasons: qualResult.reasons || [],
      },
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }
}
