import { getEligibleAssignees } from "../assignment/userEligibility.service";

export async function getLanguageAssignee(
  organizationId: string,
  assigneeIds: string[],
  language: string | null
) {
  if (!language) {
    return null;
  }

  const eligibleUsers =
    await getEligibleAssignees(
      organizationId,
      assigneeIds
    );

  const matchedUser =
    eligibleUsers.find(
      (user) => user.language === language
    );

  return matchedUser?.id ?? null;
}