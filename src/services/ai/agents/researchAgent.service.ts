import { prisma } from '../../../lib/prisma';
import { LeadEnrichmentAdapter } from '../../lead/enrichment/leadEnrichmentAdapter';
import {
  AgentEvidenceItem,
  AgentExecutionOutputPayload,
  AgentRecommendation,
  ResearchAgentInput,
  ResearchAgentMetrics,
} from '../contracts/day4AgentContracts';
import { AppError, ErrorCode } from '../../../shared/error';
import { logger } from '../../../shared/logger';

export class ResearchAgentService {
  private static enrichmentAdapter = new LeadEnrichmentAdapter(4000);

  public static async execute(
    input: ResearchAgentInput,
    options: { organizationId?: string | null; executionId: string }
  ): Promise<AgentExecutionOutputPayload<ResearchAgentMetrics>> {
    const { entityType, entityId, includeExternalEnrichment = true } = input;
    const orgId = options.organizationId;
    const evidence: AgentEvidenceItem[] = [];
    const warnings: string[] = [];
    let crmRecordsInspected = 0;
    let externalSourcesConsulted = 0;
    let enrichmentFreshness = 'NOT_APPLICABLE';

    let entityName = '';
    let companyName: string | null = null;
    let email: string | null = null;
    let domain: string | null = null;
    let entityData: Record<string, any> = {};

    // 1. Fetch CRM Record Grounding
    if (entityType === 'lead') {
      const lead = await prisma.lead.findFirst({
        where: {
          id: entityId,
          ...(orgId ? { organizationId: orgId } : {}),
        },
        include: {
          activities: { orderBy: { createdAt: 'desc' }, take: 10 },
          notes: { orderBy: { createdAt: 'desc' }, take: 5 },
          deals: { take: 5 },
        },
      });

      if (!lead) {
        throw new AppError(ErrorCode.NOT_FOUND, `Lead '${entityId}' not found for research.`, 404);
      }

      crmRecordsInspected++;
      entityName = lead.name;
      companyName = lead.company;
      email = lead.email;
      entityData = {
        name: lead.name,
        company: lead.company,
        email: lead.email,
        phone: lead.phone,
        industry: lead.industry,
        companySize: lead.companySize,
        status: lead.status,
        budget: lead.budget,
        source: lead.source,
        createdAt: lead.createdAt.toISOString(),
      };

      evidence.push({
        id: `ev-crm-lead-${lead.id}`,
        type: 'CRM_RECORD',
        source: 'CRM:Lead',
        title: `Lead Profile: ${lead.name}`,
        summary: `Lead recorded with status '${lead.status}' and source '${lead.source || 'Direct'}'. Company: ${lead.company || 'Unspecified'}.`,
        timestamp: lead.createdAt.toISOString(),
        metadata: { leadId: lead.id, status: lead.status },
      });

      if (lead.activities.length > 0) {
        crmRecordsInspected += lead.activities.length;
        evidence.push({
          id: `ev-crm-lead-activities-${lead.id}`,
          type: 'ACTIVITY',
          source: 'CRM:LeadActivity',
          title: `Recent Lead Activities (${lead.activities.length})`,
          summary: `Latest activity: ${lead.activities[0].title || lead.activities[0].type} at ${lead.activities[0].createdAt.toISOString()}`,
          timestamp: lead.activities[0].createdAt.toISOString(),
          metadata: { count: lead.activities.length },
        });
      }

      if (lead.notes.length > 0) {
        crmRecordsInspected += lead.notes.length;
        evidence.push({
          id: `ev-crm-lead-notes-${lead.id}`,
          type: 'CRM_RECORD',
          source: 'CRM:LeadNote',
          title: `CRM Notes (${lead.notes.length})`,
          summary: lead.notes[0].note.slice(0, 150),
          timestamp: lead.notes[0].createdAt.toISOString(),
        });
      }
    } else if (entityType === 'contact') {
      const contact = await prisma.contact.findFirst({
        where: {
          id: entityId,
          ...(orgId ? { organizationId: orgId } : {}),
        },
        include: {
          company: true,
          interactions: { orderBy: { createdAt: 'desc' }, take: 5 },
          Deal: { take: 5 },
        },
      });

      if (!contact) {
        throw new AppError(ErrorCode.NOT_FOUND, `Contact '${entityId}' not found for research.`, 404);
      }

      crmRecordsInspected++;
      entityName = contact.name;
      companyName = contact.company?.name || null;
      email = contact.email;
      entityData = {
        name: contact.name,
        position: contact.position,
        email: contact.email,
        phone: contact.phone,
        company: companyName,
        status: contact.status,
      };

      evidence.push({
        id: `ev-crm-contact-${contact.id}`,
        type: 'CRM_RECORD',
        source: 'CRM:Contact',
        title: `Contact Profile: ${contact.name}`,
        summary: `Position: ${contact.position || 'Unknown'}. Company: ${companyName || 'Not linked'}.`,
        timestamp: contact.createdAt.toISOString(),
      });
    } else if (entityType === 'account') {
      const customer = await prisma.customer.findFirst({
        where: {
          id: entityId,
          ...(orgId ? { organizationId: orgId } : {}),
        },
        include: {
          deals: { take: 5 },
          contact: true,
          company: true,
        },
      });

      if (!customer) {
        throw new AppError(ErrorCode.NOT_FOUND, `Account/Customer '${entityId}' not found for research.`, 404);
      }

      crmRecordsInspected += 1 + customer.deals.length;
      entityName = customer.name;
      companyName = customer.company?.name || customer.name;
      email = customer.email;
      entityData = {
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        company: companyName,
        dealCount: customer.deals.length,
      };

      evidence.push({
        id: `ev-crm-account-${customer.id}`,
        type: 'CRM_RECORD',
        source: 'CRM:Customer',
        title: `Account Profile: ${customer.name}`,
        summary: `Associated deals: ${customer.deals.length}. Contact: ${customer.contact?.name || 'Unassigned'}.`,
        timestamp: customer.createdAt.toISOString(),
      });
    }

    // 2. Safe External Enrichment Connector
    domain = this.enrichmentAdapter.extractDomain(email || companyName);
    let enrichmentResult: any = null;

    if (includeExternalEnrichment && (domain || companyName || email)) {
      externalSourcesConsulted++;
      try {
        const provider = this.enrichmentAdapter.getProvider();
        const res = await provider.enrichCompany({
          domain: domain || undefined,
          companyName: companyName || undefined,
          email: email || undefined,
        });

        if (res.success && res.fields) {
          enrichmentResult = res.fields;
          enrichmentFreshness = 'FRESH_FETCHED';
          evidence.push({
            id: `ev-ext-enrichment-${Date.now()}`,
            type: 'ENRICHMENT',
            source: `ExternalEnrichment:${provider.name}`,
            title: `Verified Firmographic Data (${companyName || domain})`,
            summary: `Verified provider enrichment: Industry '${res.fields.industry?.value || 'N/A'}', Size '${res.fields.companySize?.value || 'N/A'}'.`,
            confidence: 0.9,
            timestamp: new Date().toISOString(),
            metadata: res.fields,
          });
        } else {
          warnings.push('External enrichment provider returned partial or empty records.');
        }
      } catch (err: any) {
        // Safe tool failure handling: Do NOT throw, degrade gracefully!
        logger.warn({ err }, 'ResearchAgent: External enrichment connector failed or timed out. Degraded safely.');
        warnings.push(`External source lookup failed: ${err.message || 'Service unavailable'}. Degraded safely to CRM baseline.`);
        evidence.push({
          id: `ev-ext-enrichment-fallback-${Date.now()}`,
          type: 'EXTERNAL_SOURCE',
          source: 'ExternalEnrichment:Failed',
          title: 'External Enrichment Unavailable',
          summary: 'External provider request timed out or was unavailable. Profile grounded on internal CRM data.',
          confidence: 0.3,
          timestamp: new Date().toISOString(),
        });
      }
    }

    // 3. Build Recommendations grounded on evidence
    const recommendations: AgentRecommendation[] = [];
    const allEvidenceIds = evidence.map((e) => e.id);

    if (!companyName && !domain) {
      recommendations.push({
        id: 'rec-1',
        title: 'Gather Company Domain or Work Email',
        reason: 'Missing corporate domain hinders external firmographic enrichment and market validation.',
        evidenceIds: allEvidenceIds.slice(0, 1),
        priority: 'HIGH',
      });
    } else {
      recommendations.push({
        id: 'rec-1',
        title: 'Review Verified Account Intelligence',
        reason: `Target organization ${companyName || domain} has confirmed activity history in CRM.`,
        evidenceIds: allEvidenceIds,
        priority: 'LOW',
      });
    }

    if (entityData.status === 'NEW' || entityData.status === 'Lead') {
      recommendations.push({
        id: 'rec-2',
        title: 'Initiate Outreach Discovery Sequence',
        reason: 'Contact is in initial stage. Research indicates verified communication channels exist.',
        actionType: 'TRIGGER_COMMUNICATION',
        suggestedAction: {
          toolName: 'email_send',
          action: 'send_intro_email',
          parameters: { recipientEmail: email, entityId },
        },
        evidenceIds: allEvidenceIds,
        priority: 'MEDIUM',
      });
    }

    // 4. Calculate completeness and confidence
    let completeness = 0.5;
    if (entityData.email) completeness += 0.15;
    if (entityData.phone) completeness += 0.1;
    if (companyName) completeness += 0.15;
    if (enrichmentResult) completeness += 0.1;
    const confidence = Math.min(1.0, Math.max(0.2, completeness));

    const summary = `Research completed for ${entityType} '${entityName}' (${companyName || 'No Company'}). Inspected ${crmRecordsInspected} internal records and ${externalSourcesConsulted} external sources. ${warnings.length ? 'External enrichment ran in degraded mode.' : 'All data points grounded.'}`;

    return {
      executionId: options.executionId,
      agentSlug: 'research-agent',
      agentName: 'Context & Account Research Agent',
      status: 'SUCCESS',
      confidence,
      summary,
      recommendations,
      evidence,
      metrics: {
        crmRecordsInspected,
        externalSourcesConsulted,
        enrichmentFreshness,
        dataCompletenessScore: Math.round(confidence * 100),
      },
      details: {
        entityType,
        entityId,
        entityData,
        enrichmentResult,
      },
      warnings: warnings.length > 0 ? warnings : undefined,
    };
  }
}
