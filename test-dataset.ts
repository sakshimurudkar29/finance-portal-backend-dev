import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
async function main() {
  const ds = await prisma.uploadedDataset.findMany({ orderBy: { createdAt: 'desc' }, take: 1 });
  console.log(JSON.stringify(ds, null, 2));
}
main().catch(console.error).finally(() => prisma.$disconnect());
