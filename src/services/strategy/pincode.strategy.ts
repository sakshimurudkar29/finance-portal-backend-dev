import { getEligibleAssignees } from "../assignment/userEligibility.service";

export async function getPinCodeAssignee(
  organizationId: string,
  assigneeIds: string[],
  pinCode: string | null
) {
  if (!pinCode) {
    return null;
  }

  const eligibleUsers =
    await getEligibleAssignees(
      organizationId,
      assigneeIds
    );

  const matchedUser =
    eligibleUsers.find(
      (user) => user.pinCode === pinCode
    );

  return matchedUser?.id ?? null;
}
