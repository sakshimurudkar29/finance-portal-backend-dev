import { ProjectStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";

export async function seedProjects() {
  const organizations = await prisma.organization.findMany({
    include: {
      users: true,
      clients: true,
    },
  });

  for (const organization of organizations) {
    const projectCount = await prisma.project.count({
      where: {
        organizationId: organization.id,
      },
    });

    if (projectCount > 0) {
      console.log(
        `Projects already exist for ${organization.name}. Skipping.`
      );
      continue;
    }

    const clientId =
      organization.clients.length > 0
        ? organization.clients[0].id
        : null;

    const project1 = await prisma.project.create({
      data: {
        organizationId: organization.id,
        name: "Website Revamp",
        description: "Modernize company website",
        clientId,
        status: ProjectStatus.ACTIVE,
        startDate: new Date(),
        endDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      },
    });

    const project2 = await prisma.project.create({
      data: {
        organizationId: organization.id,
        name: "CRM Upgrade",
        description: "Upgrade CRM platform",
        clientId,
        status: ProjectStatus.PLANNING,
        startDate: new Date(),
        endDate: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
      },
    });

    await prisma.projectMilestone.createMany({
      data: [
        {
          projectId: project1.id,
          title: "Planning",
          description: "Gather requirements",
          dueDate: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
        {
          projectId: project1.id,
          title: "Development",
          description: "Implement features",
          dueDate: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
        },
        {
          projectId: project1.id,
          title: "Deployment",
          description: "Go Live",
          dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
        {
          projectId: project2.id,
          title: "Requirement Analysis",
          description: "Collect requirements",
          dueDate: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000),
        },
        {
          projectId: project2.id,
          title: "Implementation",
          description: "Build CRM modules",
          dueDate: new Date(Date.now() + 40 * 24 * 60 * 60 * 1000),
        },
      ],
    });

    for (const user of organization.users) {
      await prisma.projectMember.createMany({
        data: [
          {
            projectId: project1.id,
            userId: user.id,
          },
          {
            projectId: project2.id,
            userId: user.id,
          },
        ],
        skipDuplicates: true,
      });
    }

    console.log(`Projects seeded for ${organization.name}`);
  }

  console.log("Project seed completed.");
}