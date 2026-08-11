import { Prisma } from "@prisma/client";
import { LeadIntelligenceResponseDTO } from "../contracts/leadSignal.contract";
import { prisma } from "../lib/prisma";
import { getLeadScore } from "./leadScore.service";
import { getActiveConfig } from "./leadScoreConfig.service";

export async function createLeadIntelligenceSnapshot(
  organizationId: string,
  leadId: string,
): Promise<LeadIntelligenceResponseDTO> {
  // Resolve the active config before scoring so first use cannot race itself into v2.
  const config = await getActiveConfig(organizationId);
  const [score, lead, signals] = await Promise.all([
    getLeadScore(organizationId, leadId),
    prisma.lead.findFirst({ where: { id: leadId, organizationId }, select: { assignedToId: true, status: true } }),
    prisma.leadSignal.findMany({
      where: { organizationId, leadId }, orderBy: { occurredAt: "desc" }, take: 10,
      select: { id: true, source: true, eventType: true, occurredAt: true },
    }),
  ]);
  if (!lead) throw new Error("Lead not found");

  const values: Record<string, number> = {
    source: score.source,
    engagement: score.engagement,
    age: score.age,
    status: score.status,
    assigned: score.assigned,
  };
  const evidence = config.dimensions.map((dimension) => ({
    dimensionId: dimension.id,
    factorKey: dimension.key,
    contribution: values[dimension.key] ?? 0,
    evidence: {
      scoreComponent: dimension.key,
      recentSignals: signals.slice(0, 3).map((signal) => ({
        source: signal.source, eventType: signal.eventType, occurredAt: signal.occurredAt.toISOString(),
      })),
    },
  }));
  const actions = [
    !lead.assignedToId && { action: "Assign an owner", rationale: "The lead has no assigned owner.", priority: 100 },
    score.engagement === 0 && { action: "Initiate contact", rationale: "No email, call, or meeting engagement has been recorded.", priority: 90 },
    lead.status === "NEW" && { action: "Qualify the lead", rationale: "The lead is still in the NEW status.", priority: 80 },
  ].filter((action): action is { action: string; rationale: string; priority: number } => Boolean(action));

  const snapshot = await prisma.leadScoreSnapshot.create({
    data: {
      organizationId,
      leadId,
      configId: config.id,
      totalScore: score.total,
      evidence: {
        create: evidence.map((item, index) => ({
          ...item,
          signalId: signals[index]?.id,
          evidence: item.evidence as Prisma.InputJsonValue,
        })),
      },
      suggestions: { create: actions },
    },
    include: { evidence: { include: { dimension: true } }, suggestions: true },
  });

  return {
    leadId,
    organizationId,
    score: { total: snapshot.totalScore, max: snapshot.maxScore ?? undefined, configVersion: config.version, generatedAt: snapshot.generatedAt },
    dimensions: snapshot.evidence.map((item) => ({
      key: item.dimension?.key ?? item.factorKey,
      label: item.dimension?.label ?? item.factorKey,
      score: item.contribution,
      evidence: [{ factorKey: item.factorKey, contribution: item.contribution, evidence: item.evidence as Record<string, unknown> }],
    })),
    nextBestActions: snapshot.suggestions.map((item) => ({
      action: item.action,
      rationale: item.rationale,
      priority: item.priority,
      metadata: (item.metadata as Record<string, unknown> | null) ?? undefined,
    })),
  };
}
