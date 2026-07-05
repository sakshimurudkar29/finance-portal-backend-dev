import {
  MergeSummary,
} from "./types";

import {
  createMergeSummary,
  finalizeMergeSummary,
  incrementSummary,
} from "./summary.service";

import {
  MergeRelationFunction,
  RelationMergeContext,
  mergeContactEmails,
  mergeContactCalls,
  mergeContactMeetings,
  mergeContactDeals,
  mergeContactWhatsapp,
} from "./relation";

interface RelationExecutor {
  summaryField: keyof Omit<
    MergeSummary,
    "totalMerged" | "durationMs"
  >;

  handler: MergeRelationFunction;
}

const RELATION_EXECUTORS: readonly RelationExecutor[] =
  [
    {
      summaryField:
        "emailsMerged",
      handler:
        mergeContactEmails,
    },
    {
      summaryField:
        "callsMerged",
      handler:
        mergeContactCalls,
    },
    {
      summaryField:
        "meetingsMerged",
      handler:
        mergeContactMeetings,
    },
    {
      summaryField:
        "dealsMerged",
      handler:
        mergeContactDeals,
    },
    {
      summaryField:
        "whatsappMerged",
      handler:
        mergeContactWhatsapp,
    },
  ];

export async function mergeRelations(
  context: RelationMergeContext
): Promise<MergeSummary> {
  const startedAt = Date.now();

  const summary =
    createMergeSummary();

  for (const executor of RELATION_EXECUTORS) {
    const result =
      await executor.handler(
        context
      );

    incrementSummary(
      summary,
      executor.summaryField,
      result.affectedRows
    );
  }

  return finalizeMergeSummary(
    summary,
    startedAt
  );
}