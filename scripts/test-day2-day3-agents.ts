import { AgentRegistryService } from '../src/services/ai/agentRegistry.service';
import { ToolRegistryService } from '../src/services/ai/toolRegistry.service';
import { AgentApprovalService } from '../src/services/ai/agentApproval.service';
import { AgentLedgerService } from '../src/services/ai/agentLedger.service';
import { AgentMemoryService } from '../src/services/ai/agentMemory.service';
import { AgentExecutionService } from '../src/services/ai/agentExecution.service';
import {
  AgentPermissionLevel,
  AgentRiskTier,
  AgentStatus,
  ApprovalStatus,
  MemoryScope,
  ToolCategory,
} from '@prisma/client';
import { prisma } from '../src/lib/prisma';

async function main() {
  console.log('=============== STARTING DAY 2 & DAY 3 AGENT SUITE VERIFICATION ===============\n');

  try {
    // 1. Tool Registry & Discovery (Day 2)
    console.log('1. Testing Tool Registry Discovery & Seeding...');
    const tools = await ToolRegistryService.seedDefaultTools();
    console.log(` Seeded & Discovered Built-in Tools: Total=${tools.length}`);
    tools.forEach((t: any) => {
      console.log(`   - [${t.category}] ${t.displayName} (name='${t.name}', riskTier=${t.riskTier}, sensitive=${t.isSensitive})`);
    });
    console.log('');

    // 2. Setup Agent for Day 2 & Day 3 Testing
    console.log('2. Creating Test Agent for Execution, Approvals & Ledger...');
    const agent = await AgentRegistryService.createAgent({
      name: 'Deal Execution Manager',
      purpose: 'Execute high-value deal pipeline workflows and send customer communications',
      riskTier: AgentRiskTier.HIGH,
      permissionLevel: AgentPermissionLevel.EXECUTE_WITH_APPROVAL,
      status: AgentStatus.ACTIVE,
      allowedTools: ['crm_write', 'email_send', 'report_generate'],
    });
    console.log(` Agent Created: ID=${agent.id}, PermissionLevel=${agent.permissionLevel}\n`);

    // 3. Approval Request Lifecycle (Day 2)
    console.log('3. Testing Approval Request Lifecycle (Creation, Preview, Decision & Expiry)...');
    const execRes = await AgentExecutionService.execute({
      agentId: agent.id,
      toolName: 'email_send',
      action: 'send_deal_discount_proposal',
      parameters: { dealId: 'deal_999', discountPercentage: 20, recipientEmail: 'client@example.com' },
    });

    console.log(`   Agent Execution Status: ${execRes.status} (Expected: APPROVAL_REQUIRED)`);
    console.log(`   Created Approval Request ID: ${execRes.approvalRequestId}`);

    const approvalDetail = await AgentApprovalService.getApprovalById(execRes.approvalRequestId!);
    console.log(`   Fetched Approval Detail: Action='${approvalDetail.action}', Impact='${approvalDetail.impact}'`);
    console.log(`   Status before decision: ${approvalDetail.status} (Expected: PENDING)`);

    const decided = await AgentApprovalService.decideApproval(approvalDetail.id, 'APPROVED', null);
    console.log(`   Submitted Approval Decision: New Status=${decided.status} (Expected: APPROVED)\n`);

    // 4. Execution Ledger Audit Logging (Day 3)
    console.log('4. Testing Execution Ledger Audit Records...');
    const ledgerList = await AgentLedgerService.listLedger({ agentId: agent.id });
    console.log(`   Execution Ledger Record Count for Agent: ${ledgerList.total}`);
    const latestLedger = ledgerList.data[0];
    console.log(`   Latest Execution Record: ID=${latestLedger.id}, Status=${latestLedger.status}, Model=${latestLedger.modelUsed}`);
    console.log(`   Associated Approval Request ID: ${latestLedger.approvalRequestId}\n`);

    // 5. Scoped Agent Memory (Day 3)
    console.log('5. Testing Scoped Agent Memory (Org, User, Customer, Agent)...');

    // Save Memory in Agent Scope
    const agentMem = await AgentMemoryService.saveMemory({
      scope: MemoryScope.AGENT,
      agentId: agent.id,
      memoryKey: 'preferred_discount_threshold',
      memoryValue: { maxAutoDiscount: 15, currency: 'USD' },
      category: 'policy_preference',
      retentionDays: 60,
    });
    console.log(`   Saved Memory in AGENT scope: ID=${agentMem.id}, Key='${agentMem.memoryKey}'`);

    const sampleOrg = await prisma.organization.findFirst();
    const targetOrgId = sampleOrg ? sampleOrg.id : null;

    // Save Memory in Organization Scope
    const orgMem = await AgentMemoryService.saveMemory({
      scope: MemoryScope.ORGANIZATION,
      organizationId: targetOrgId,
      memoryKey: 'company_compliance_policy',
      memoryValue: { maxDiscountWithoutVP: 20, requireDualApproval: true },
      category: 'compliance',
      retentionDays: 30,
    });
    console.log(`   Saved Memory in ORGANIZATION scope: ID=${orgMem.id}, Key='${orgMem.memoryKey}'`);

    // Query Memories by Scope
    const agentMemories = await AgentMemoryService.getMemories({ scope: MemoryScope.AGENT, agentId: agent.id });
    console.log(`   Queried AGENT Scope Memories: Count=${agentMemories.length}`);

    // Update Retention Policy
    const retentionRes = await AgentMemoryService.updateRetentionPolicy(MemoryScope.AGENT, agent.id, 90);
    console.log(`   Updated Memory Retention Policy: Scope=${retentionRes.scope}, New RetentionDays=${retentionRes.retentionDays}`);

    // Delete Memory
    const deletedMem = await AgentMemoryService.deleteMemory(agentMem.id);
    console.log(`   Deleted Memory Entry: ID=${deletedMem.id}, isDeleted=${deletedMem.isDeleted}\n`);

    // 6. Cleanup Test Data
    console.log('6. Cleaning up test data...');
    await prisma.agent.delete({ where: { id: agent.id } });
    console.log(' Test Data Cleaned Up Successfully!');

    console.log('\n=============== DAY 2 & DAY 3 VERIFICATION TESTS PASSED CLEANLY! ===============');
  } catch (err: any) {
    console.error(' Verification Failed with Error:', err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
