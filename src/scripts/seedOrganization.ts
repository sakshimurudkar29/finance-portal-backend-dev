import { prisma } from "../lib/prisma";

export async function seedOrganization() {
  const existing = await prisma.organization.findFirst({
    where: {
      slug: "zyoris",
    },
  });

  if (existing) {
    console.log("Organization already exists.");
    return;
  }

  const organization = await prisma.organization.create({
    data: {
      name: "Zyoris",
      slug: "zyoris",
    },
  });

  console.log(`Organization created: ${organization.name}`);
}