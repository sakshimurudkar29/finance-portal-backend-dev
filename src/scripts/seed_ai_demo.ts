import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding 5 additional demo records for Agent Registry, Tool Registry, Approval Queue, and Execution Ledger...');

  const scenarios = [
    {
      tool: { name: 'crm_deal_updater', displayName: 'Deal Stage Updater', category: 'CRM', desc: 'Updates CRM deal stages autonomously.' },
      agent: { name: 'Pipeline Manager', purpose: 'Keeps CRM pipelines up to date by analyzing call transcripts.' },
      approval: { action: 'update_deal', preview: { dealId: '1001', newStage: 'Closed Won' }, impact: 'Changes revenue forecast.' },
      ledger: { prompt: 'Move Acme Corp to Closed Won', output: 'Pending review', status: 'APPROVAL_REQUIRED' }
    },
    {
      tool: { name: 'slack_notifier', displayName: 'Slack Broadcast', category: 'COMMUNICATION', desc: 'Sends @channel messages in Slack.' },
      agent: { name: 'Win Announcer', purpose: 'Celebrates closed deals in the company Slack.' },
      approval: { action: 'send_slack', preview: { channel: '#sales', message: 'Huge win at Acme!' }, impact: 'Broadcasts to entire company.' },
      ledger: { prompt: 'Announce Acme win', output: 'Sent', status: 'SUCCESS' }
    },
    {
      tool: { name: 'contract_generator', displayName: 'Contract PDF Generator', category: 'WORKFLOWS', desc: 'Generates legally binding contracts.' },
      agent: { name: 'Legal Assistant', purpose: 'Drafts contracts for enterprise clients.' },
      approval: { action: 'generate_pdf', preview: { client: 'TechCorp', terms: 'Standard SLA' }, impact: 'Creates legal liability.' },
      ledger: { prompt: 'Draft contract for TechCorp', output: 'Contract Drafted', status: 'SUGGESTION_ONLY' }
    },
    {
      tool: { name: 'calendar_invite', displayName: 'Calendar Inviter', category: 'CALENDAR', desc: 'Schedules meetings with external clients.' },
      agent: { name: 'SDR Scheduling Agent', purpose: 'Books intro calls with prospects.' },
      approval: { action: 'create_event', preview: { to: 'prospect@startup.io', time: 'Tomorrow 10AM' }, impact: 'Books time on executive calendar.' },
      ledger: { prompt: 'Book meeting with prospect', output: 'Invite sent', status: 'SUCCESS' }
    },
    {
      tool: { name: 'data_exporter', displayName: 'Customer Data Exporter', category: 'REPORTS', desc: 'Exports full customer lists to CSV.' },
      agent: { name: 'Analytics Helper', purpose: 'Helps analysts pull data for reports.' },
      approval: { action: 'export_csv', preview: { table: 'users', limit: 'all' }, impact: 'High data exfiltration risk.' },
      ledger: { prompt: 'Export all users', output: 'Blocked by security policy', status: 'BLOCKED' }
    }
  ];

  for (let i = 0; i < scenarios.length; i++) {
    const s = scenarios[i];
    const timestamp = Date.now() + i; // Ensure unique slugs/names
    
    // 1. Tool Registry Data
    const tool = await prisma.toolDefinition.create({
      data: {
        name: `${s.tool.name}_${timestamp}`,
        displayName: s.tool.displayName,
        category: s.tool.category as any,
        description: s.tool.desc,
        riskTier: i % 2 === 0 ? 'HIGH' : 'MEDIUM',
        isSensitive: i % 2 === 0,
        parametersSchema: { type: 'object' },
        isActive: true,
      }
    });

    // 2. Agent Registry Data
    const agent = await prisma.agent.create({
      data: {
        name: s.agent.name,
        slug: `agent-${timestamp}`,
        purpose: s.agent.purpose,
        riskTier: i % 2 === 0 ? 'HIGH' : 'MEDIUM',
        permissionLevel: i % 2 === 0 ? 'EXECUTE_WITH_APPROVAL' : 'AUTONOMOUS',
        status: 'ACTIVE',
        allowedTools: [tool.name],
      }
    });

    // 3. Approval Queue Data
    const approval = await prisma.agentApprovalRequest.create({
      data: {
        agentId: agent.id,
        toolId: tool.id,
        toolName: tool.name,
        action: s.approval.action,
        actionPreview: s.approval.preview,
        impact: s.approval.impact,
        status: s.ledger.status === 'SUCCESS' ? 'APPROVED' : (s.ledger.status === 'BLOCKED' ? 'REJECTED' : 'PENDING'),
        expiresAt: new Date(Date.now() + 1000 * 60 * 60 * 24),
      }
    });

    // 4. Execution Ledger Data
    await prisma.agentExecutionLedger.create({
      data: {
        agentId: agent.id,
        initiatorType: 'USER',
        modelUsed: 'gemini-2.5-pro',
        promptInput: { text: s.ledger.prompt },
        outputResult: { message: s.ledger.output },
        status: s.ledger.status as any,
        durationMs: Math.floor(Math.random() * 2000) + 200,
        approvalRequestId: approval.id,
      }
    });
  }

  console.log('Successfully seeded 5 additional demo scenarios.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
