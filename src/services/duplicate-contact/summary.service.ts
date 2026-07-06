import {
  MergeSummary,
} from "./types";

export function createMergeSummary(): MergeSummary {
  return {
    totalMerged: 0,

    emailsMerged: 0,

    callsMerged: 0,

    meetingsMerged: 0,

    dealsMerged: 0,

    whatsappMerged: 0,

    durationMs: 0,
  };
}

export function incrementSummary(
  summary: MergeSummary,
  field: keyof Omit<
    MergeSummary,
    "totalMerged" | "durationMs"
  >,
  value: number
): void {
  summary[field] += value;
}

export function calculateTotalMerged(
  summary: MergeSummary
): number {
  return (
    summary.emailsMerged +
    summary.callsMerged +
    summary.meetingsMerged +
    summary.dealsMerged +
    summary.whatsappMerged
  );
}

export function finalizeMergeSummary(
  summary: MergeSummary,
  startedAt: number
): MergeSummary {
  summary.totalMerged =
    calculateTotalMerged(summary);

  summary.durationMs =
    Date.now() - startedAt;

  return summary;
}