import { prisma } from "../../lib/prisma";
import { updateRoundRobinState } from "../assignmentRule.service";
import { getEligibleAssignees } from "../assignment/userEligibility.service";

export async function getRoundRobinAssignee(
  organizationId: string,
  ruleId: string,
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

  const eligibleIds = eligibleUsers.map(
    (user) => user.id
  );

  const rule =
    await prisma.leadAssignmentRule.findUnique({
      where: {
        id: ruleId,
      },
      select: {
        lastAssignedIndex: true,
      },
    });

  if (!rule) {
    return null;
  }

  const nextIndex =
    rule.lastAssignedIndex %
    eligibleIds.length;

  const assignedToId =
    eligibleIds[nextIndex];

  await updateRoundRobinState(
    ruleId,
    (nextIndex + 1) %
      eligibleIds.length
  );

  return assignedToId;
}