import { LeadAssignmentStrategy, LeadStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AssignmentAnalyticsQueryInput } from "../validators/assignmentAnalytics.validator";

export async function getAssignmentAnalytics(
  organizationId: string,
  query: AssignmentAnalyticsQueryInput
) {
  const where: Prisma.LeadAssignmentHistoryWhereInput = {
    organizationId,
    createdAt: {
      gte: query.from,
      lte: query.to,
    },
    assignedToId: query.userId,
    strategy: query.strategy,
  };

  const histories = await prisma.leadAssignmentHistory.findMany({
    where,
    include: {
      assignedTo: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
      lead: {
        select: {
          id: true,
          status: true,
          createdAt: true,
          updatedAt: true,
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  const totalAssignments = histories.length;

  const distribution = new Map<
    string,
    {
      userId: string;
      name: string;
      email: string;
      assignments: number;
    }
  >();

  const strategyDistribution = new Map<
    LeadAssignmentStrategy,
    number
  >();

  let converted = 0;
  let responseTimeTotal = 0;

  for (const history of histories) {
    const existingUser = distribution.get(history.assignedToId);

    if (existingUser) {
      existingUser.assignments++;
    } else {
      distribution.set(history.assignedToId, {
        userId: history.assignedTo.id,
        name: history.assignedTo.name,
        email: history.assignedTo.email,
        assignments: 1,
      });
    }

    strategyDistribution.set(
      history.strategy,
      (strategyDistribution.get(history.strategy) ?? 0) + 1
    );

    if (
      history.lead.status === LeadStatus.WON
    ) {
      converted++;
    }

    responseTimeTotal +=
      history.lead.updatedAt.getTime() -
      history.createdAt.getTime();
  }

  const averageResponseTime =
    totalAssignments === 0
      ? 0
      : Math.round(
          responseTimeTotal /
            totalAssignments /
            1000
        );

  const conversionRate =
    totalAssignments === 0
      ? 0
      : Number(
          (
            (converted / totalAssignments) *
            100
          ).toFixed(2)
        );

  return {
    overview: {
      totalAssignments,
      totalConverted: converted,
      conversionRate,
      averageResponseTimeSeconds:
        averageResponseTime,
    },
    distribution: Array.from(
      distribution.values()
    ).sort(
      (a, b) =>
        b.assignments - a.assignments
    ),
    strategyBreakdown: Array.from(
      strategyDistribution.entries()
    ).map(([strategy, assignments]) => ({
      strategy,
      assignments,
      percentage:
        totalAssignments === 0
          ? 0
          : Number(
              (
                (assignments /
                  totalAssignments) *
                100
              ).toFixed(2)
            ),
    })),
  };
}