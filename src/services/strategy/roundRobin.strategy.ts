import { prisma } from "../../lib/prisma";
import { updateRoundRobinState } from "../assignmentRule.service";

export async function getRoundRobinAssignee(
  ruleId: string,
  assigneeIds: string[]
) {
  if (assigneeIds.length === 0) {
    return null;
  }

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
    assigneeIds.length;

  const assignedToId =
    assigneeIds[nextIndex];

  await updateRoundRobinState(
    ruleId,
    (nextIndex + 1) %
      assigneeIds.length
  );

  return assignedToId;
}