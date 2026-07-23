import { LeadAssignmentRule } from "@prisma/client";

type LeadForAssignment = {
  territory: string | null;
  product: string |null;
  city: string | null;
  state: string | null;
  country: string | null;
  language: string | null;
  pinCode: string | null;
  budget: number | null;
};

function matchesArray(
  ruleValues: string[],
  leadValue: string | null
) {
  if (ruleValues.length === 0) {
    return true;
  }

  if (!leadValue) {
    return false;
  }

  return ruleValues.includes(leadValue);
}

function matchesBudget(
  minBudget: number | null,
  maxBudget: number | null,
  budget: number | null
) {
  if (budget === null) {
    return minBudget === null && maxBudget === null;
  }

  if (
    minBudget !== null &&
    budget < minBudget
  ) {
    return false;
  }

  if (
    maxBudget !== null &&
    budget > maxBudget
  ) {
    return false;
  }

  return true;
}

export function findMatchingAssignmentRule(
  rules: LeadAssignmentRule[],
  lead: LeadForAssignment
) {
  const sortedRules = [...rules].sort(
    (a, b) => a.priority - b.priority
  );

  for (const rule of sortedRules) {
    if (
      !matchesArray(
        rule.territories,
        lead.territory
      )
    ) {
      continue;
    }

    if (
      !matchesArray(
        rule.products,
        lead.product
      )
    ) {
      continue;
    }

    if (
      !matchesArray(
        rule.cities,
        lead.city
      )
    ) {
      continue;
    }

    if (
      !matchesArray(
        rule.states,
        lead.state
      )
    ) {
      continue;
    }

    if (
      !matchesBudget(
        rule.minBudget,
        rule.maxBudget,
        lead.budget
      )
    ) {
      continue;
    }

    return rule;
  }

  return null;
}