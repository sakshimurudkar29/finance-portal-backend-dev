import { ToolRegistryService } from '../src/services/ai/toolRegistry.service';
import { AgentRegistryService } from '../src/services/ai/agentRegistry.service';
import { prisma } from '../src/lib/prisma';

async function main() {
  console.log('--- Seeding Default Tools ---');
  const tools = await ToolRegistryService.seedDefaultTools();
  console.log(`Successfully seeded/verified ${tools.length} tools.`);

  console.log('--- Seeding Day 4 Core Production Agents ---');
  const agents = await AgentRegistryService.seedDay4Agents();
  console.log(`Successfully seeded/verified ${agents.length} production agents:`);
  for (const agent of agents) {
    console.log(` - [${agent.slug}] ${agent.name} (${agent.permissionLevel}, ${agent.riskTier})`);
  }
}

main()
  .catch((err) => {
    console.error('Error during Day 4 agent seeding:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
