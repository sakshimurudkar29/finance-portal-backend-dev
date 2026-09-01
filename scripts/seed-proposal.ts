import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  // Get any organization
  const org = await prisma.organization.findFirst();
  if (!org) {
    console.log("No organization found. Please seed the DB first.");
    return;
  }

  // Get a customer or create a dummy one if needed for the ID (since it's just a string in CrmUpdateProposal we can fake it for testing UI)
  
  const proposal = await prisma.crmUpdateProposal.create({
    data: {
      organizationId: org.id,
      targetEntityType: 'CUSTOMER',
      targetEntityId: 'dummy-customer-id-123',
      fieldChanges: {
        budget: { oldValue: 5000, newValue: 10000 },
        lifecycleState: { oldValue: 'PROSPECT', newValue: 'ACTIVE' }
      },
      evidenceIds: ['email-thread-456', 'call-transcript-789'],
      riskLevel: 'MEDIUM',
      rationale: 'Customer mentioned increasing their budget on the last discovery call.',
      status: 'PENDING'
    }
  });

  console.log('Created test proposal:', proposal.id);
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
