import {
  LeadAssignmentStrategy,
  LeadStatus,
  Prisma,
} from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AssignmentAnalyticsQueryInput } from "../validators/assignmentAnalytics.validator";

export async function getAssignmentAnalytics(
  organizationId: string,
  query: AssignmentAnalyticsQueryInput
) {
  const where: Prisma.LeadAssignmentHistoryWhereInput = {
    organizationId,
  };

  if (query.from || query.to) {
    where.createdAt = {};

    if (query.from) {
      where.createdAt.gte = query.from;
    }

    if (query.to) {
      where.createdAt.lte = query.to;
    }
  }

  if (query.userId) {
    where.assignedToId = query.userId;
  }

  if (query.strategy) {
    where.strategy = query.strategy;
  }

  const histories =
    await prisma.leadAssignmentHistory.findMany({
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

  const totalAssignments =
    histories.length;

  const distribution = new Map<
    string,
    {
      userId: string;
      name: string;
      email: string;
      assignments: number;
    }
  >();

  const strategyPerformance =
    new Map<
      LeadAssignmentStrategy,
      {
        assignments: number;
        converted: number;
      }
    >();

  const timeline = new Map<
    string,
    number
  >();

  let converted = 0;
  let responseTimeTotal = 0;

  for (const history of histories) {
    const distributionEntry =
      distribution.get(
        history.assignedToId
      );

    if (distributionEntry) {
      distributionEntry.assignments++;
    } else {
      distribution.set(
        history.assignedToId,
        {
          userId:
            history.assignedTo.id,
          name:
            history.assignedTo.name,
          email:
            history.assignedTo.email,
          assignments: 1,
        }
      );
    }

    const strategyEntry =
      strategyPerformance.get(
        history.strategy
      ) ?? {
        assignments: 0,
        converted: 0,
      };

    strategyEntry.assignments++;

    const responseSeconds =
      Math.round(
        (history.lead.updatedAt.getTime() -
          history.createdAt.getTime()) /
        1000
      );

    responseTimeTotal +=
      responseSeconds;

    if (
      history.lead.status ===
      LeadStatus.WON
    ) {
      converted++;
      strategyEntry.converted++;
    }

    strategyPerformance.set(
      history.strategy,
      strategyEntry
    );

    const bucket = (() => {
      switch (query.groupBy) {
        case "MONTH":
          return history.createdAt
            .toISOString()
            .slice(0, 7);

        case "WEEK": {
          const date =
            new Date(
              history.createdAt
            );

          date.setDate(
            date.getDate() -
            date.getDay()
          );

          return date
            .toISOString()
            .slice(0, 10);
        }

        case "USER":
          return (
            history.assignedTo.name
          );

        case "STRATEGY":
          return history.strategy;

        case "DAY":
        default:
          return history.createdAt
            .toISOString()
            .slice(0, 10);
      }
    })();

    timeline.set(
      bucket,
      (timeline.get(bucket) ?? 0) +
      1
    );
  }

  const averageResponseTimeSeconds =
    totalAssignments === 0
      ? 0
      : Math.round(
        responseTimeTotal /
        totalAssignments
      );

  const conversionRate =
    totalAssignments === 0
      ? 0
      : Number(
        (
          (converted /
            totalAssignments) *
          100
        ).toFixed(2)
      );

  const distributionData =
    Array.from(
      distribution.values()
    ).sort(
      (a, b) =>
        b.assignments -
        a.assignments
    );

  const topAssignees =
    distributionData.slice(0, 5);

  const responseTime = [
    {
      averageResponseTimeSeconds,
    },
  ];

  const strategyBreakdown = Array.from(
    strategyPerformance.entries()
  ).map(([strategy, value]) => ({
    strategy,
    assignments: value.assignments,
    converted: value.converted,
    conversionRate:
      value.assignments === 0
        ? 0
        : Number(
          (
            (value.converted /
              value.assignments) *
            100
          ).toFixed(2)
        ),
    percentage:
      totalAssignments === 0
        ? 0
        : Number(
          (
            (value.assignments /
              totalAssignments) *
            100
          ).toFixed(2)
        ),
  }));

  const timelineData = Array.from(
    timeline.entries()
  )
    .map(([label, assignments]) => ({
      label,
      assignments,
    }))
    .sort((a, b) =>
      a.label.localeCompare(b.label)
    );

  return {
    overview: {
      totalAssignments,
      totalConverted: converted,
      conversionRate,
      averageResponseTimeSeconds,
    },

    summary: {
      totalAssignments,
      avgResponseTime:
        averageResponseTimeSeconds,
      conversionRate,
    },

    distribution: distributionData,

    topAssignees,

    responseTime,

    conversionRate: [
      {
        totalAssignments,
        converted,
        conversionRate,
      },
    ],

    strategyPerformance:
      strategyBreakdown,

    strategyBreakdown,

    timeline: timelineData,
  };
}