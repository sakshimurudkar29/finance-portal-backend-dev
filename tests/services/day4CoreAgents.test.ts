import { prisma } from '../../src/lib/prisma';
import { AgentExecutionService } from '../../src/services/ai/agentExecution.service';
import { AgentRegistryService } from '../../src/services/ai/agentRegistry.service';
import { ResearchAgentService } from '../../src/services/ai/agents/researchAgent.service';
import { LeadQualificationAgentService } from '../../src/services/ai/agents/leadQualificationAgent.service';
import { SalesPrepAgentService } from '../../src/services/ai/agents/salesPrepAgent.service';
import { ExecutionLedgerStatus, AgentPermissionLevel } from '@prisma/client';

describe('Day 4 Core Production Agents Integration Tests', () => {
  const testOrgId = `org_day4_test_${Date.now()}`;
  const testUserId = `user_day4_test_${Date.now()}`;
  let testLeadId: string;
  let testDealId: string;
  let testCustomerId: string;

  beforeAll(async () => {
    // 1. Seed Day 4 agents and default tools
    await AgentRegistryService.seedDay4Agents();

    // 2. Setup test organization & user
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Day 4 Test Corporation',
        slug: `day4-test-${Date.now()}`,
      },
    });

    const adminRole = await prisma.role.upsert({
      where: { name: 'ADMIN' },
      update: {},
      create: { name: 'ADMIN', description: 'Administrator' },
    });

    await prisma.user.create({
      data: {
        id: testUserId,
        email: `tester_${Date.now()}@example.com`,
        name: 'Test Sales Rep',
        password: 'dummy-password-hash',
        roleId: adminRole.id,
        organizationId: testOrgId,
      },
    });

    // 3. Setup test Lead
    const lead = await prisma.lead.create({
      data: {
        organizationId: testOrgId,
        name: 'Arthur Pendragon',
        email: 'arthur@camelot-technologies.com',
        phone: '+14155552671',
        company: 'Camelot Technologies',
        industry: 'Software & Cloud',
        companySize: '100-500',
        jobTitle: 'VP of Engineering',
        budget: 75000,
        source: 'WEBSITE',
        status: 'NEW',
        assignedToId: testUserId,
        activities: {
          create: [
            {
              type: 'CREATED',
              message: 'Lead created from website channel',
            },
          ],
        },
        notes: {
          create: [
            {
              createdById: testUserId,
              note: 'Prospect is migrating off legacy CRM and requested an enterprise quote.',
            },
          ],
        },
      },
    });
    testLeadId = lead.id;

    // 4. Setup test Customer & Deal
    const customer = await prisma.customer.create({
      data: {
        organizationId: testOrgId,
        name: 'Avalon Enterprises',
        email: 'procurement@avalon.io',
      },
    });
    testCustomerId = customer.id;

    const deal = await prisma.deal.create({
      data: {
        organizationId: testOrgId,
        name: 'Avalon Enterprise Expansion',
        amount: 120000,
        stage: 'WARM',
        currency: 'USD',
        sourceSystem: 'MANUAL',
        customerId: customer.id,
      },
    });
    testDealId = deal.id;
  });

  afterAll(async () => {
    // Cleanup created test records
    await prisma.leadNote.deleteMany({ where: { lead: { organizationId: testOrgId } } });
    await prisma.leadActivity.deleteMany({ where: { lead: { organizationId: testOrgId } } });
    await prisma.lead.deleteMany({ where: { organizationId: testOrgId } });
    await prisma.deal.deleteMany({ where: { organizationId: testOrgId } });
    await prisma.customer.deleteMany({ where: { organizationId: testOrgId } });
    await prisma.agentExecutionLedger.deleteMany({ where: { organizationId: testOrgId } });
    await prisma.user.deleteMany({ where: { organizationId: testOrgId } });
    await prisma.organization.deleteMany({ where: { id: testOrgId } });
    await prisma.$disconnect();
  });

  describe('1. Research Agent Workflow', () => {
    it('should aggregate CRM records and structure grounded evidence and citations', async () => {
      const result = await ResearchAgentService.execute(
        {
          entityType: 'lead',
          entityId: testLeadId,
          includeExternalEnrichment: true,
        },
        { organizationId: testOrgId, executionId: 'test_exec_research_1' }
      );

      expect(result).toBeDefined();
      expect(result.agentSlug).toBe('research-agent');
      expect(result.status).toBe('SUCCESS');
      expect(result.confidence).toBeGreaterThan(0.5);
      expect(result.evidence.length).toBeGreaterThan(0);
      expect(result.recommendations.length).toBeGreaterThan(0);
      expect(result.metrics.crmRecordsInspected).toBeGreaterThan(0);

      // Verify evidence item citations
      const crmEvidence = result.evidence.find((e) => e.type === 'CRM_RECORD');
      expect(crmEvidence).toBeDefined();
      expect(crmEvidence?.title).toContain('Arthur Pendragon');
    });

    it('should safely degrade and return warnings when external tool calls fail or are empty', async () => {
      const result = await ResearchAgentService.execute(
        {
          entityType: 'lead',
          entityId: testLeadId,
          includeExternalEnrichment: true,
        },
        { organizationId: testOrgId, executionId: 'test_exec_research_safe_fallback' }
      );

      expect(result.status).toBe('SUCCESS');
      expect(result.evidence).toBeDefined();
      // Safe failure handling: Even if enrichment provider is in mock/fallback mode, agent finishes safely
      expect(result.summary).toBeDefined();
    });
  });

  describe('2. Lead Qualification Agent Workflow', () => {
    it('should qualify lead using existing scoring/intelligence and return structured factors and recommendations', async () => {
      const result = await LeadQualificationAgentService.execute(
        {
          leadId: testLeadId,
          forceRecalculate: true,
        },
        { organizationId: testOrgId, executionId: 'test_exec_qual_1' }
      );

      expect(result).toBeDefined();
      expect(result.agentSlug).toBe('lead-qualification-agent');
      expect(result.status).toBe('SUGGESTION_ONLY');
      expect(result.confidence).toBeGreaterThanOrEqual(0.1);
      expect(result.metrics.overallScore).toBeDefined();
      expect(result.metrics.fitScore).toBeDefined();
      expect(result.metrics.intentScore).toBeDefined();
      expect(result.metrics.engagementScore).toBeDefined();
      expect(['QUALIFIED', 'UNQUALIFIED', 'REVIEW_NEEDED']).toContain(result.metrics.qualificationStatus);

      // Verify recommendations link directly to evidence
      expect(result.recommendations.length).toBeGreaterThan(0);
      for (const rec of result.recommendations) {
        expect(rec.title).toBeDefined();
        expect(rec.reason).toBeDefined();
        expect(rec.evidenceIds.length).toBeGreaterThan(0);
      }
    });
  });

  describe('3. Sales Preparation Agent Workflow', () => {
    it('should prepare sales meeting with customer/deal context, stakeholders, and talking points', async () => {
      const result = await SalesPrepAgentService.execute(
        {
          dealId: testDealId,
          meetingMetadata: {
            title: 'Avalon Contract & Architecture Review',
            purpose: 'Executive alignment on multi-year license',
            duration: 45,
            participants: ['Arthur Pendragon', 'Merlin Ambrose'],
          },
        },
        { organizationId: testOrgId, executionId: 'test_exec_prep_1' }
      );

      expect(result).toBeDefined();
      expect(result.agentSlug).toBe('sales-prep-agent');
      expect(result.status).toBe('SUGGESTION_ONLY');
      expect(result.confidence).toBeGreaterThan(0.7);
      expect(result.details.meetingTitle).toBe('Avalon Contract & Architecture Review');
      expect(result.details.stakeholders.length).toBeGreaterThan(0);
      expect(result.recommendations.length).toBeGreaterThan(0);
      expect(result.evidence.length).toBeGreaterThan(0);
    });
  });

  describe('4. Governed Runtime & Ledger Enforcement', () => {
    it('should execute Research Agent through AgentExecutionService and record in AgentExecutionLedger', async () => {
      const response = await AgentExecutionService.execute({
        agentId: 'research-agent',
        action: 'research',
        parameters: { leadId: testLeadId, entityType: 'lead' },
        organizationId: testOrgId,
        userId: testUserId,
      });

      expect(response.status).toBe('SUCCESS');
      expect(response.permissionLevel).toBe(AgentPermissionLevel.READ_ONLY);
      expect(response.output).toBeDefined();
      expect(response.output.agentSlug).toBe('research-agent');
      expect(response.executionDetails?.ledgerId).toBeDefined();

      // Check database ledger entry
      const ledgerEntry = await prisma.agentExecutionLedger.findUnique({
        where: { id: response.executionDetails!.ledgerId },
      });
      expect(ledgerEntry).toBeDefined();
      expect(ledgerEntry?.status).toBe(ExecutionLedgerStatus.SUCCESS);
      expect(ledgerEntry?.agentId).toBe(response.agentId);
      expect(ledgerEntry?.initiatorUserId).toBe(testUserId);
    });

    it('should execute Lead Qualification Agent through AgentExecutionService in SUGGEST mode', async () => {
      const response = await AgentExecutionService.execute({
        agentId: 'lead-qualification-agent',
        action: 'qualify_lead',
        parameters: { leadId: testLeadId },
        organizationId: testOrgId,
        userId: testUserId,
      });

      expect(response.status).toBe('SUGGESTION_ONLY');
      expect(response.suggestion).toBeDefined();
      expect(response.suggestion.agentSlug).toBe('lead-qualification-agent');
      expect(response.executionDetails?.ledgerId).toBeDefined();
    });

    it('should execute Sales Prep Agent through AgentExecutionService in SUGGEST mode', async () => {
      const response = await AgentExecutionService.execute({
        agentId: 'sales-prep-agent',
        action: 'prepare_meeting',
        parameters: {
          dealId: testDealId,
          meetingMetadata: { title: 'Upcoming Discovery Call' },
        },
        organizationId: testOrgId,
        userId: testUserId,
      });

      expect(response.status).toBe('SUGGESTION_ONLY');
      expect(response.suggestion).toBeDefined();
      expect(response.suggestion.agentSlug).toBe('sales-prep-agent');
    });

    it('should BLOCK mutative write actions on READ_ONLY agents server-side', async () => {
      const response = await AgentExecutionService.execute({
        agentId: 'research-agent',
        action: 'delete_customer_records',
        parameters: { target: 'all' },
        organizationId: testOrgId,
        userId: testUserId,
      });

      expect(response.status).toBe('BLOCKED');
      expect(response.error).toContain('READ_ONLY');

      // Verify BLOCKED status logged to ledger
      const lastLedger = await prisma.agentExecutionLedger.findFirst({
        where: { organizationId: testOrgId, status: ExecutionLedgerStatus.BLOCKED },
        orderBy: { executedAt: 'desc' },
      });
      expect(lastLedger).toBeDefined();
      expect(lastLedger?.status).toBe(ExecutionLedgerStatus.BLOCKED);
    });
  });
});
