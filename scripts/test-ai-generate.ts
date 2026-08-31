import { PrismaClient } from '@prisma/client';
import { CrmUpdateProposalExtractionService } from '../src/services/ai/crmUpdateProposalExtraction.service';

const prisma = new PrismaClient();

async function main() {
  const org = await prisma.organization.findFirst();
  if (!org) {
    console.log("No organization found. Please seed the DB first.");
    return;
  }

  const customer = await prisma.customer.findFirst({ where: { organizationId: org.id } });
  if (!customer) {
    console.log("No customer found. Please seed the DB first.");
    return;
  }

  const transcript = `
Agent: Hi there, how are things going at ${customer.name || 'Acme'}?
Client: It's going well. I wanted to let you know that our budget for this quarter has been approved to increase to $25,000.
Agent: That's great news! I'll update that in our system. Also, since we signed the paperwork, I assume we are fully active now?
Client: Yes, we are officially an active customer.
  `;

  const currentEntitiesContext = [
    {
      type: "CUSTOMER",
      id: customer.id,
      currentData: {
        name: customer.name,
        budget: 5000,
        lifecycleState: customer.lifecycleState
      }
    }
  ];

  console.log("Running AI extraction service directly...");
  
  const extractionService = new CrmUpdateProposalExtractionService();
  const extracted = await extractionService.extractProposals(transcript, currentEntitiesContext);

  console.log(JSON.stringify(extracted, null, 2));
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
