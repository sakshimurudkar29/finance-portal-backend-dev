import {
  MergeSummary,
} from "./types";

import {
  createMergeSummary,
  finalizeMergeSummary,
  incrementSummary,
} from "./summary.service";

import {
  RelationMergeContext,
  MergeRelationFunction,
} from "./relation";

import {
  mergeLeadNotes,
  mergeLeadActivities,
  mergeOrganizationActivities,
  mergeLeadStatusHistory,
  mergeLeadAssignments,
  mergeLeadTasks,
  mergeLeadMeetings,
  mergeLeadEmails,
  mergeLeadDeals,
  mergeLeadWhatsapp,
  mergeLeadTags,
} from "./relation";

/**
 * Relation Merge Orchestrator
 */

interface RelationExecutor {
  summaryField: keyof Omit<
    MergeSummary,
    "totalMerged" | "durationMs"
  >;

  handler: MergeRelationFunction;
}

const RELATION_EXECUTORS: readonly RelationExecutor[] = [
  {
    summaryField: "notesMerged",
    handler: mergeLeadNotes,
  },
  {
    summaryField: "activitiesMerged",
    handler: mergeLeadActivities,
  },
  {
    summaryField: "organizationActivitiesMerged",
    handler: mergeOrganizationActivities,
  },
  {
    summaryField: "statusHistoryMerged",
    handler: mergeLeadStatusHistory,
  },
  {
    summaryField: "assignmentsMerged",
    handler: mergeLeadAssignments,
  },
  {
    summaryField: "tasksMerged",
    handler: mergeLeadTasks,
  },
  {
    summaryField: "meetingsMerged",
    handler: mergeLeadMeetings,
  },
  {
    summaryField: "emailsMerged",
    handler: mergeLeadEmails,
  },
  {
    summaryField: "dealsMerged",
    handler: mergeLeadDeals,
  },
  {
    summaryField: "whatsappMerged",
    handler: mergeLeadWhatsapp,
  },
  {
    summaryField: "tagsMerged",
    handler: mergeLeadTags,
  },
];

export async function mergeRelations(
  context: RelationMergeContext
): Promise<MergeSummary> {
  const startedAt = Date.now();

  const summary = createMergeSummary();

  for (const executor of RELATION_EXECUTORS) {
    const result = await executor.handler(
      context
    );

    incrementSummary(
      summary,
      executor.summaryField,
      result.affectedRows
    );
  }

 /*//logs 
 let result;

console.log("mergeLeadNotes");
result = await mergeLeadNotes(context);
incrementSummary(
  summary,
  "notesMerged",
  result.affectedRows
);

console.log("mergeLeadActivities");
result = await mergeLeadActivities(context);
incrementSummary(
  summary,
  "activitiesMerged",
  result.affectedRows
);

console.log("mergeOrganizationActivities");
result =
  await mergeOrganizationActivities(
    context
  );
incrementSummary(
  summary,
  "organizationActivitiesMerged",
  result.affectedRows
);

console.log("mergeLeadStatusHistory");
result =
  await mergeLeadStatusHistory(
    context
  );
incrementSummary(
  summary,
  "statusHistoryMerged",
  result.affectedRows
);

console.log("mergeLeadAssignments");
result =
  await mergeLeadAssignments(
    context
  );
incrementSummary(
  summary,
  "assignmentsMerged",
  result.affectedRows
);

console.log("mergeLeadTasks");
result =
  await mergeLeadTasks(
    context
  );
incrementSummary(
  summary,
  "tasksMerged",
  result.affectedRows
);

console.log("mergeLeadMeetings");
result =
  await mergeLeadMeetings(
    context
  );
incrementSummary(
  summary,
  "meetingsMerged",
  result.affectedRows
);

console.log("mergeLeadEmails");
result =
  await mergeLeadEmails(
    context
  );
incrementSummary(
  summary,
  "emailsMerged",
  result.affectedRows
);

console.log("mergeLeadDeals");
result =
  await mergeLeadDeals(
    context
  );
incrementSummary(
  summary,
  "dealsMerged",
  result.affectedRows
);

console.log("mergeLeadWhatsapp");
result =
  await mergeLeadWhatsapp(
    context
  );
incrementSummary(
  summary,
  "whatsappMerged",
  result.affectedRows
);

console.log("mergeLeadTags");
result =
  await mergeLeadTags(
    context
  );
incrementSummary(
  summary,
  "tagsMerged",
  result.affectedRows
);
//logs end */
  return finalizeMergeSummary(
    summary,
    startedAt
  );
}