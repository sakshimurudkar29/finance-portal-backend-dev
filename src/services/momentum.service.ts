export type MomentumTrend = "Rising" | "Falling" | "Stable";
export interface MomentumScore { trend: MomentumTrend; velocity: number; change: number; recentSignals: number; priorSignals: number }

export function calculateMomentum(signalDates: Date[], now = new Date()): MomentumScore {
  const day = 86_400_000;
  const recentStart = now.getTime() - 7 * day;
  const priorStart = now.getTime() - 14 * day;
  const recentSignals = signalDates.filter((date) => date.getTime() >= recentStart && date.getTime() <= now.getTime()).length;
  const priorSignals = signalDates.filter((date) => date.getTime() >= priorStart && date.getTime() < recentStart).length;
  const velocity = recentSignals / 7;
  const change = priorSignals === 0 ? (recentSignals === 0 ? 0 : 1) : (recentSignals - priorSignals) / priorSignals;
  const trend: MomentumTrend = change > 0.15 ? "Rising" : change < -0.15 ? "Falling" : "Stable";
  return { trend, velocity: Math.round(velocity * 100) / 100, change: Math.round(change * 1000) / 1000, recentSignals, priorSignals };
}
