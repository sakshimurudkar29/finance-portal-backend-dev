import { Lead } from "@prisma/client";

type Criterion = { weight?: number; values?: string[]; min?: number; max?: number };
export type IcpCriteria = Partial<Record<"industry" | "size" | "location" | "title" | "budget", Criterion>>;
export type FitFactor = { factor: "industry" | "size" | "location" | "title" | "budget"; contribution: number; maxContribution: number; explanation: string };
export type FitScore = { score: number; factors: FitFactor[] };

const defaults: Required<IcpCriteria> = {
  industry: { weight: 20, values: [] }, size: { weight: 20, values: [] }, location: { weight: 20, values: [] },
  title: { weight: 20, values: [] }, budget: { weight: 20 },
};

const normalized = (value?: string | null) => value?.trim().toLowerCase() ?? "";
const matchesValues = (value: string, values?: string[]) => !values?.length || values.some((target) => value.includes(normalized(target)));

export function scoreLeadFit(lead: Pick<Lead, "industry" | "companySize" | "city" | "state" | "country" | "jobTitle" | "budget">, criteria: IcpCriteria = {}): FitScore {
  const configured = { ...defaults, ...criteria };
  const weights = Object.values(configured).reduce((sum, criterion) => sum + (criterion.weight ?? 0), 0) || 100;
  const inputs = {
    industry: normalized(lead.industry), size: normalized(lead.companySize),
    location: [lead.city, lead.state, lead.country].map(normalized).filter(Boolean).join(" "),
    title: normalized(lead.jobTitle),
  };
  const factors = (Object.keys(configured) as FitFactor["factor"][]).map((factor) => {
    const criterion = configured[factor];
    const maxContribution = ((criterion.weight ?? 0) / weights) * 100;
    const actual = factor === "budget" ? lead.budget : inputs[factor];
    const matched = factor === "budget"
      ? typeof actual === "number" && (criterion.min === undefined || actual >= criterion.min) && (criterion.max === undefined || actual <= criterion.max)
      : Boolean(actual) && matchesValues(actual as string, criterion.values);
    const explanation = matched
      ? `${factor} matches the configured ICP criterion.`
      : !actual ? `${factor} is unavailable on the lead.` : `${factor} does not match the configured ICP criterion.`;
    return { factor, contribution: matched ? maxContribution : 0, maxContribution, explanation };
  });
  return { score: Math.round(factors.reduce((sum, item) => sum + item.contribution, 0) * 100) / 100, factors };
}
