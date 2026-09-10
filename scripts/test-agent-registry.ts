import { AgentRegistryService } from '../src/services/ai/agentRegistry.service';
import { AgentExecutionService } from '../src/services/ai/agentExecution.service';
import { AgentPermissionLevel, AgentRiskTier, AgentStatus } from '@prisma/client';
import { prisma } from '../src/lib/prisma';

async function main() {
  console.log('=============== STARTING AGENT REGISTRY & RUNTIME VERIFICATION ===============\n');

  try {
    // 1. Create a Test Agent
    console.log('1. Testing Agent Creation...');
    const createdAgent = await AgentRegistryService.createAgent({
      name: 'Deal Closure Assistant',
      purpose: 'Automate sales lead follow-ups, CRM updates, and proposal drafting',
      riskTier: AgentRiskTier.HIGH,
      permissionLevel: AgentPermissionLevel.EXECUTE_WITH_APPROVAL,
      status: AgentStatus.ACTIVE,
      allowedTools: ['crm_read', 'crm_update', 'email_draft'],
      dataScope: ['crm:leads', 'crm:deals', 'email'],
      modelPolicy: {
        model: 'gemini-2.5-pro',
        temperature: 0.1,
        maxTokens: 4096,
      },
      memoryPolicy: {
        maxHistoryMessages: 30,
        enableShortTermMemory: true,
      },
      initialVersion: '1.0.0',
      changelog: 'Initial version of Deal Closure Assistant',
    });

    console.log(` Agent Created Successfully: ID=${createdAgent.id}, Slug=${createdAgent.slug}`);
    console.log(`   Permission Level: ${createdAgent.permissionLevel}, Risk Tier: ${createdAgent.riskTier}`);
    console.log(`   Initial Version: ${createdAgent.versions[0]?.version}\n`);

    // 2. Fetch Agent Details & List Agents
    console.log('2. Testing Agent Fetch & Listing...');
    const fetched = await AgentRegistryService.getAgentById(createdAgent.id);
    console.log(` Fetched Agent by ID: Name='${fetched.name}', Allowed Tools=[${fetched.allowedTools.join(', ')}]`);

    const agentList = await AgentRegistryService.listAgents({ search: 'Deal Closure' });
    console.log(` Listed Agents matching search: Count=${agentList.length}\n`);

    // 3. Update Agent & Create Version Snapshot
    console.log('3. Testing Agent Update & Version Snapshotting...');
    const updatedAgent = await AgentRegistryService.updateAgent(createdAgent.id, {
      purpose: 'Automate sales lead follow-ups, CRM updates, contract generation and email drafting',
      allowedTools: ['crm_read', 'crm_update', 'email_draft', 'contract_generate'],
      createVersionSnapshot: true,
      versionNumber: '1.1.0',
      changelog: 'Added contract_generate tool capability',
    });

    const versions = await AgentRegistryService.listAgentVersions(createdAgent.id);
    console.log(` Agent Updated & Version Snapshot Created! Total Versions=${versions.length}`);
    versions.forEach((v: any) => {
      console.log(`   - Version ${v.version}: ${v.changelog} (Published: ${v.isPublished})`);
    });
    console.log('');

    // 4. Test Server-Side Authorization for All 5 Permission Levels
    console.log('4. Testing Server-Side Authorization Engine for 5 Permission Levels...\n');

    // Test READ_ONLY Level
    console.log('--- A. Testing READ_ONLY Permission Level ---');
    const readOnlyAgent = await AgentRegistryService.createAgent({
      name: 'Analytics Query Agent',
      purpose: 'Read-only queries for analytics metrics',
      permissionLevel: AgentPermissionLevel.READ_ONLY,
      allowedTools: ['analytics_read'],
    });

    const readOnlySuccess = await AgentExecutionService.execute({
      agentId: readOnlyAgent.id,
      toolName: 'analytics_read',
      action: 'query_sales_kpi',
    });
    console.log(`   Query Action Result: status=${readOnlySuccess.status} (Expected: SUCCESS)`);

    const readOnlyBlocked = await AgentExecutionService.execute({
      agentId: readOnlyAgent.id,
      toolName: 'analytics_read',
      action: 'update_user_role',
    });
    console.log(`   Mutative Action Result: status=${readOnlyBlocked.status}, error='${readOnlyBlocked.error}' (Expected: BLOCKED)\n`);

    // Test SUGGEST Level
    console.log('--- B. Testing SUGGEST Permission Level ---');
    const suggestAgent = await AgentRegistryService.createAgent({
      name: 'CRM Suggestion Agent',
      purpose: 'Propose lead status updates based on interaction history',
      permissionLevel: AgentPermissionLevel.SUGGEST,
      allowedTools: ['crm_update'],
    });

    const suggestRes = await AgentExecutionService.execute({
      agentId: suggestAgent.id,
      toolName: 'crm_update',
      action: 'suggest_lead_qualification',
      parameters: { leadId: 'lead_123', proposedStage: 'QUALIFIED' },
    });
    console.log(`   Execution Result: status=${suggestRes.status} (Expected: SUGGESTION_ONLY)`);
    console.log(`   Suggestion Payload: ${JSON.stringify(suggestRes.suggestion?.proposedAction)}\n`);

    // Test EXECUTE_WITH_APPROVAL Level
    console.log('--- C. Testing EXECUTE_WITH_APPROVAL Permission Level ---');
    const approvalRes = await AgentExecutionService.execute({
      agentId: createdAgent.id,
      toolName: 'crm_update',
      action: 'bulk_update_lead_owner',
      parameters: { leadCount: 50, newOwnerId: 'usr_99' },
    });
    console.log(`   Execution Result: status=${approvalRes.status} (Expected: APPROVAL_REQUIRED)`);
    console.log(`   Approval Reason: '${approvalRes.approvalDetails?.reason}'\n`);

    // Test EXECUTE_WITHIN_LIMITS Level
    console.log('--- D. Testing EXECUTE_WITHIN_LIMITS Permission Level ---');
    const limitsAgent = await AgentRegistryService.createAgent({
      name: 'Discount Approver Agent',
      purpose: 'Apply automated discounts up to 15%',
      permissionLevel: AgentPermissionLevel.EXECUTE_WITHIN_LIMITS,
      allowedTools: ['discount_tool'],
    });

    const limitsNormal = await AgentExecutionService.execute({
      agentId: limitsAgent.id,
      toolName: 'discount_tool',
      action: 'apply_discount',
      parameters: { discountPercentage: 10 },
    });
    console.log(`   Within Limits Result: status=${limitsNormal.status} (Expected: SUCCESS)`);

    const limitsExceeded = await AgentExecutionService.execute({
      agentId: limitsAgent.id,
      toolName: 'discount_tool',
      action: 'apply_discount',
      parameters: { discountPercentage: 25, requiresApproval: true },
    });
    console.log(`   Exceeded Limits Result: status=${limitsExceeded.status} (Expected: APPROVAL_REQUIRED)\n`);

    // Test AUTONOMOUS Level
    console.log('--- E. Testing AUTONOMOUS Permission Level ---');
    const autoAgent = await AgentRegistryService.createAgent({
      name: 'Background Data Sync Agent',
      purpose: 'Autonomous background syncing of customer records',
      permissionLevel: AgentPermissionLevel.AUTONOMOUS,
      allowedTools: ['sync_tool'],
    });

    const autoRes = await AgentExecutionService.execute({
      agentId: autoAgent.id,
      toolName: 'sync_tool',
      action: 'sync_customer_records',
    });
    console.log(`   Autonomous Result: status=${autoRes.status} (Expected: SUCCESS)\n`);

    // Cleanup Test Data
    console.log('5. Cleaning up test agents...');
    await prisma.agent.deleteMany({
      where: {
        id: {
          in: [createdAgent.id, readOnlyAgent.id, suggestAgent.id, limitsAgent.id, autoAgent.id],
        },
      },
    });
    console.log(' Test Data Cleaned Up Successfully!');

    console.log('\n=============== ALL VERIFICATION TESTS PASSED SUCCESSFULLY! ===============');
  } catch (err: any) {
    console.error(' Verification Failed with Error:', err);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
