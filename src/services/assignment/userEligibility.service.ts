import { LeaveStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma";

export async function getEligibleAssignees(
  organizationId: string,
  assigneeIds: string[]
) {
  if (assigneeIds.length === 0) {
    return [];
  }

  const now = new Date();

  const users = await prisma.user.findMany({
  where: {
    organizationId,
    id: {
      in: assigneeIds,
    },
    isActive: true,
    isSuspended: false,
    isOffline: false,
  },
  select: {
    id: true,
    country: true,
    language: true,
    pinCode: true,
    employee: {
      include: {
        leaveRequests: {
          where: {
            status: LeaveStatus.APPROVED,
            startDate: {
              lte: now,
            },
            endDate: {
              gte: now,
            },
          },
        },
      },
    },
  },
});

  return users.filter(
    (user) =>
      !user.employee ||
      user.employee.leaveRequests.length === 0
  );
}