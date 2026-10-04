import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
async function run() {
  const jobs = await prisma.leadImportJob.findMany({ orderBy: { createdAt: 'desc' }, take: 1 });
  console.log("Error Message:", jobs[0]?.errorMessage);
  console.log("Status:", jobs[0]?.status);
  console.log("Created At:", jobs[0]?.createdAt);
}
run();
