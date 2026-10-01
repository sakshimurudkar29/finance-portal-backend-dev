import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
async function run() {
  const jobs = await prisma.leadImportJob.findMany({ orderBy: { createdAt: 'desc' }, take: 1 });
  console.log("Total rows:", jobs[0]?.totalRows);
  console.log("Processed rows:", jobs[0]?.processedRows);
  console.log("Success rows:", jobs[0]?.successRows);
}
run();
