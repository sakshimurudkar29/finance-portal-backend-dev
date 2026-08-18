import { prisma } from "../lib/prisma";
import {
  calculateLeadScore,
  LeadScoreBreakdown,
} from "../utils/scoreCalculator";
import { getLeadScoreConfig } from "./leadScoreConfig.service";

export async function getLeadScore(
  organizationId: string,
  leadId: string
): Promise<LeadScoreBreakdown> {
  const lead = await prisma.lead.findFirst({
    where: {
      id: leadId,
      organizationId,
    },
    include: {
      emails: {
        select: {
          id: true,
        },
      },
      meetings: {
        select: {
          id: true,
        },
      },
    },
  });

  if (!lead) {
    throw new Error("Lead not found");
  }

const callCount =
  lead.email
    ? await prisma.call.count({
        where: {
          organizationId,
          contact: {
            email: lead.email,
          },
        },
      })
    : 0;

  const config =
    await getLeadScoreConfig(
      organizationId
    );

  return calculateLeadScore(
    {
      source: lead.source,
      status: lead.status,
      assignedToId:
        lead.assignedToId,
      createdAt:
        lead.createdAt,
      emailCount:
        lead.emails.length,
      callCount,
      meetingCount:
        lead.meetings.length,
    },
    {
      sourceWeights:
        config.sourceWeights as Record<
          string,
          number
        >,
      statusWeights:
        config.statusWeights as Record<
          string,
          number
        >,
      emailWeight:
        config.emailWeight,
      callWeight:
        config.callWeight,
      meetingWeight:
        config.meetingWeight,
      assignedWeight:
        config.assignedWeight,
      newLeadWeight:
        config.newLeadWeight,
      agingPenaltyPerDay:
        config.agingPenaltyPerDay,
      cadenceLambdas: config.cadenceLambdas as Record<string, number> | undefined,
    }
  );
}

export async function getLeadScores(
  organizationId: string
) {
  const leads =
    await prisma.lead.findMany({
      where: {
        organizationId,
      },
      include: {
        emails: {
          select: {
            id: true,
          },
        },
        meetings: {
          select: {
            id: true,
          },
        },
      },
    });

  const config =
    await getLeadScoreConfig(
      organizationId
    );

  const result = await Promise.all(
    leads.map(async (lead) => {
     const callCount =
  lead.email
    ? await prisma.call.count({
        where: {
          organizationId,
          contact: {
            email: lead.email,
          },
        },
      })
    : 0;

      const score =
        calculateLeadScore(
          {
            source: lead.source,
            status: lead.status,
            assignedToId:
              lead.assignedToId,
            createdAt:
              lead.createdAt,
            emailCount:
              lead.emails.length,
            callCount,
            meetingCount:
              lead.meetings.length,
          },
          {
            sourceWeights:
              config.sourceWeights as Record<
                string,
                number
              >,
            statusWeights:
              config.statusWeights as Record<
                string,
                number
              >,
            emailWeight:
              config.emailWeight,
            callWeight:
              config.callWeight,
            meetingWeight:
              config.meetingWeight,
            assignedWeight:
              config.assignedWeight,
            newLeadWeight:
              config.newLeadWeight,
            agingPenaltyPerDay:
              config.agingPenaltyPerDay,
            cadenceLambdas: config.cadenceLambdas as Record<string, number> | undefined,
          }
        );

      return {
        lead,
        score,
      };
    })
  );

  return result.sort(
    (a, b) =>
      b.score.total -
      a.score.total
  );
}
