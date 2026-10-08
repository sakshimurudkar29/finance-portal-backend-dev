import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();
async function run() {
  const job = await prisma.leadImportJob.findUnique({ where: { id: "cmupkbepo000t5jxjyzjedzkk" } });
  console.log("Created At:", job?.createdAt);
}
run();
