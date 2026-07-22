import { prisma } from "../../lib/prisma";

export async function getEqualDistributionAssignee(
  organizationId: string,
  assigneeIds: string[]
) {
  if (assigneeIds.length === 0) {
    return null;
  }

  const users = await Promise.all(
    assigneeIds.map(async (userId) => {
      const count = await prisma.lead.count({
        where: {
          organizationId,
          assignedToId: userId,
        },
      });

      return {
        userId,
        count,
      };
    })
  );

  users.sort((a, b) => {
    if (a.count !== b.count) {
      return a.count - b.count;
    }

    return a.userId.localeCompare(
      b.userId
    );
  });

  return users[0].userId;
}