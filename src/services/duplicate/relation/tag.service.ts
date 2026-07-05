import {
  RelationMergeContext,
  RelationMergeResult,
} from "./types";

/**
 * Merge Lead Tags
 */
export async function mergeLeadTags(
  context: RelationMergeContext
): Promise<RelationMergeResult> {
  const {
    tx,
    primaryLead,
    duplicateLead,
  } = context;

  const [
    primaryTags,
    duplicateTags,
  ] = await Promise.all([
    tx.leadTag.findMany({
      where: {
        leadId: primaryLead.id,
      },
      select: {
        id: true,
        label: true,
      },
    }),

    tx.leadTag.findMany({
      where: {
        leadId: duplicateLead.id,
      },
      select: {
        id: true,
        label: true,
      },
    }),
  ]);

  const existingLabels = new Set(
    primaryTags.map((tag) =>
      tag.label.toLowerCase()
    )
  );

  let affectedRows = 0;

  for (const tag of duplicateTags) {
    const normalizedLabel =
      tag.label.toLowerCase();

    if (existingLabels.has(normalizedLabel)) {
      await tx.leadTag.delete({
        where: {
          id: tag.id,
        },
      });

      continue;
    }

    await tx.leadTag.updateMany({
      where: {
        id: tag.id,
      },
      data: {
        leadId: primaryLead.id,
      },
    });

    existingLabels.add(normalizedLabel);

    affectedRows++;
  }

  return {
    affectedRows,
  };
}