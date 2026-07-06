import {
  MergeSummary,
} from "./types";

/**
 * Merge Summary Helpers
 */

export function createMergeSummary(): MergeSummary {
  return {
    totalMerged: 0,

    notesMerged: 0,

    tagsMerged: 0,

    activitiesMerged: 0,

    organizationActivitiesMerged: 0,

    statusHistoryMerged: 0,

    assignmentsMerged: 0,

    tasksMerged: 0,

    meetingsMerged: 0,

    emailsMerged: 0,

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
    summary.notesMerged +
    summary.tagsMerged +
    summary.activitiesMerged +
    summary.organizationActivitiesMerged +
    summary.statusHistoryMerged +
    summary.assignmentsMerged +
    summary.tasksMerged +
    summary.meetingsMerged +
    summary.emailsMerged +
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