/** Central exponential decay primitive shared by freshness, engagement, and risk. */
export function computeDecay(value: number, daysSince: number, lambda: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(daysSince) || !Number.isFinite(lambda)) return 0;
  return value * Math.exp(-Math.max(0, lambda) * Math.max(0, daysSince));
}

export function resolveCadenceValue(values: Record<string, number> | null | undefined, cadence: string, fallback: number): number {
  const value = values?.[cadence] ?? values?.default ?? fallback;
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
