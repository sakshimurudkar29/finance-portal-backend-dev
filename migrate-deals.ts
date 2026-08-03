import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Starting deal stage migration...');

  console.log('Migrating DealActivity...');
  await prisma.dealActivity.updateMany({
    where: { oldStage: 'QUALIFIED' as any },
    data: { oldStage: 'NEW' as any }
  });
  await prisma.dealActivity.updateMany({
    where: { newStage: 'QUALIFIED' as any },
    data: { newStage: 'NEW' as any }
  });

  await prisma.dealActivity.updateMany({
    where: { oldStage: 'PROPOSAL' as any },
    data: { oldStage: 'WARM' as any }
  });
  await prisma.dealActivity.updateMany({
    where: { newStage: 'PROPOSAL' as any },
    data: { newStage: 'WARM' as any }
  });

  await prisma.dealActivity.updateMany({
    where: { oldStage: 'NEGOTIATION' as any },
    data: { oldStage: 'HOT' as any }
  });
  await prisma.dealActivity.updateMany({
    where: { newStage: 'NEGOTIATION' as any },
    data: { newStage: 'HOT' as any }
  });

  console.log('Migrating LeadStatusHistory...');
  await prisma.leadStatusHistory.updateMany({
    where: { fromStatus: 'CONTACTED' as any },
    data: { fromStatus: 'WARM' as any }
  });
  await prisma.leadStatusHistory.updateMany({
    where: { toStatus: 'CONTACTED' as any },
    data: { toStatus: 'WARM' as any }
  });

  await prisma.leadStatusHistory.updateMany({
    where: { fromStatus: 'QUALIFIED' as any },
    data: { fromStatus: 'HOT' as any }
  });
  await prisma.leadStatusHistory.updateMany({
    where: { toStatus: 'QUALIFIED' as any },
    data: { toStatus: 'HOT' as any }
  });

  await prisma.leadStatusHistory.updateMany({
    where: { fromStatus: 'CLOSED' as any },
    data: { fromStatus: 'WON' as any }
  });
  await prisma.leadStatusHistory.updateMany({
    where: { toStatus: 'CLOSED' as any },
    data: { toStatus: 'WON' as any }
  });

  console.log('Migration complete!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
