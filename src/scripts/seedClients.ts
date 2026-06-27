import { prisma } from "../lib/prisma";

export async function seedClients() {
  const organizations = await prisma.organization.findMany();

  for (const organization of organizations) {
    const count = await prisma.client.count({
      where: {
        organizationId: organization.id,
      },
    });

    if (count > 0) {
      console.log(`Clients already exist for ${organization.name}. Skipping.`);
      continue;
    }

    await prisma.client.createMany({
      data: [
        {
          organizationId: organization.id,
          name: "ABC Technologies",
          email: `abc-${organization.id}@demo.com`,
          phone: "9876543210",
        },
        {
          organizationId: organization.id,
          name: "Global Solutions",
          email: `global-${organization.id}@demo.com`,
          phone: "9876543211",
        },
        {
          organizationId: organization.id,
          name: "Acme Corporation",
          email: `acme-${organization.id}@demo.com`,
          phone: "9876543212",
        },
      ],
    });

    console.log(`Clients seeded for ${organization.name}`);
  }

  console.log("Client seed completed.");
}