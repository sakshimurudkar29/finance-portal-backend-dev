import { getEligibleAssignees } from "../assignment/userEligibility.service";

export async function getCountryAssignee(
  organizationId: string,
  assigneeIds: string[],
  country: string | null
) {
  if (!country) {
    return null;
  }

  const eligibleUsers =
    await getEligibleAssignees(
      organizationId,
      assigneeIds
    );

  const matchedUser =
    eligibleUsers.find(
      (user) => user.country === country
    );

  return matchedUser?.id ?? null;
}