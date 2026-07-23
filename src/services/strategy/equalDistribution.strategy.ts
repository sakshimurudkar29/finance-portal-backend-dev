import { prisma } from "../../lib/prisma";
import { getEligibleAssignees } from "../assignment/userEligibility.service";

export async function getEqualDistributionAssignee(
  organizationId: string,
  assigneeIds: string[]
) {
  const eligibleUsers =
    await getEligibleAssignees(
      organizationId,
      assigneeIds
    );

  if (eligibleUsers.length === 0) {
    return null;
  }

  const users = await Promise.all(
    eligibleUsers.map(async (user) => {
      const count = await prisma.lead.count({
        where: {
          organizationId,
          assignedToId: user.id,
        },
      });

      return {
        userId: user.id,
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