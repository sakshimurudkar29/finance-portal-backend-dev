import "dotenv/config";

import { seedRoles } from "./seedRoles";
import { seedAutomation } from "./seedAutomation";
import { seedHR } from "./seedHR";
import { seedFinance } from "./seedFinance";
import { seedProjects } from "./seedProjects";
import { seedClients } from "./seedClients";
import { seedOrganization } from "./seedOrganization";
import { seedDemoData } from "./seedDemoData";
import { seedPermissions } from "../services/rbac/permissionSeed.service";
<<<<<<< HEAD
=======
import { seedIntegrationEngine } from "./seedIntegrationEngine";
>>>>>>> ba2fe54 (add Integration domain schema foundation)

type SeedFunction = () => Promise<void>;

const seeds: Record<string, SeedFunction> = {
  organization: seedOrganization,
  roles: seedRoles,
  permissions: seedPermissions,
  demo: seedDemoData,
  automation: seedAutomation,
  clients: seedClients,
  hr: seedHR,
  finance: seedFinance,
  projects: seedProjects,
<<<<<<< HEAD
=======
  integration: seedIntegrationEngine,
>>>>>>> ba2fe54 (add Integration domain schema foundation)
};

async function main() {
  const seedName = process.argv[2];

  if (!seedName) {
    // Run all seeds
    for (const [name, fn] of Object.entries(seeds)) {
      await fn();
    }
    return;
  }

  if (seeds[seedName]) {
    await seeds[seedName]();
  } else {
    console.error(`❌ Seed "${seedName}" not found. Available seeds: ${Object.keys(seeds).join(", ")}`);
    process.exit(1);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    const { prisma } = await import("../lib/prisma");
    await prisma.$disconnect();
  });