import { DealSlippageResult } from "./types";

export class DealSlippageService {
  /**
   * Deterministic expected-close slippage detection
   */
  public static detectSlippage(deal: any, asOfDate: Date = new Date()): DealSlippageResult {
    const isTerminal = ["WON", "LOST", "DEAD"].includes((deal.stage || "").toUpperCase());
    const closeDate = deal.closeDate ? new Date(deal.closeDate) : null;

    if (isTerminal || !closeDate) {
      return {
        dealId: deal.id,
        isSlipped: false,
        daysSlipped: 0,
        originalCloseDate: closeDate,
        currentCloseDate: closeDate,
        currentStage: deal.stage,
        slippageTimestamp: asOfDate,
        reason: isTerminal ? "Deal is already closed." : "No expected close date defined.",
        evidence: { isTerminal, hasCloseDate: Boolean(closeDate) },
      };
    }

    const isPast = asOfDate.getTime() > closeDate.getTime();
    const daysPast = isPast
      ? Math.floor((asOfDate.getTime() - closeDate.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    // Check if close date was postponed compared to earliest snapshot or activity
    let originalCloseDate: Date | null = closeDate;
    if (deal.snapshots && deal.snapshots.length > 0) {
      const sortedSnapshots = [...deal.snapshots].sort(
        (a: any, b: any) => new Date(a.asOfDate).getTime() - new Date(b.asOfDate).getTime()
      );
      if (sortedSnapshots[0].closeDate) {
        originalCloseDate = new Date(sortedSnapshots[0].closeDate);
      }
    }

    const wasPostponed =
      originalCloseDate && closeDate.getTime() > originalCloseDate.getTime();
    const daysPostponed = wasPostponed
      ? Math.floor((closeDate.getTime() - originalCloseDate!.getTime()) / (1000 * 60 * 60 * 24))
      : 0;

    const isSlipped = isPast || wasPostponed;
    const daysSlipped = Math.max(daysPast, daysPostponed);

    let reason = "Expected close date is on schedule.";
    if (isPast && wasPostponed) {
      reason = `Close date was postponed by ${daysPostponed} days and has now passed target by ${daysPast} days while deal remains in ${deal.stage} stage.`;
    } else if (isPast) {
      reason = `Expected close date (${closeDate.toISOString().split("T")[0]}) has passed by ${daysPast} days while deal remains open.`;
    } else if (wasPostponed) {
      reason = `Target close date was pushed back by ${daysPostponed} days from initial target.`;
    }

    return {
      dealId: deal.id,
      isSlipped,
      daysSlipped,
      originalCloseDate,
      currentCloseDate: closeDate,
      currentStage: deal.stage,
      slippageTimestamp: asOfDate,
      reason,
      evidence: {
        isPastCloseDate: isPast,
        daysPastCloseDate: daysPast,
        wasPostponed,
        daysPostponed,
        closeDate: closeDate.toISOString(),
        stage: deal.stage,
      },
    };
  }
}

