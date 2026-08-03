const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log("Dropping old datasets...");
  
  // Using Prisma ORM instead of raw queries to properly cascade
  await prisma.datasetColumn.deleteMany({});
  await prisma.datasetAnalysis.deleteMany({});
  await prisma.generatedChart.deleteMany({});
  await prisma.datasetConversation.deleteMany({});
  await prisma.uploadedDataset.deleteMany({});
  
  console.log("Deleted old dataset records.");
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
