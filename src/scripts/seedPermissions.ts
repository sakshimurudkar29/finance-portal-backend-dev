console.log(process.env.DATABASE_URL);
import { seedPermissions } from "../services/rbac/permissionSeed.service";
import { prisma } from "../lib/prisma";

async function main() {
  await seedPermissions();
}

main()
  .then(async () => {
    await prisma.$disconnect();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });