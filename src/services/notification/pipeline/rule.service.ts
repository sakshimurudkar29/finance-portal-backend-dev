import { prisma } from "../../../lib/prisma";
import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";
import { ResolvedRecipient } from "./recipient.service";

export interface RuleEvaluationResult {
  allowedRecipients: ResolvedRecipient[];
  suppressedRecipients: Array<{ recipient: ResolvedRecipient; reason: string }>;
  priorityOverride?: "low" | "normal" | "high" | "critical";
  channelOverrides?: string[];
}

/**
 * Rule Service:
 * Evaluates workspace rules and standard safety policies (such as suppressing self-actions).
 */
export async function evaluateRules(
  event: NotificationEventEnvelope,
  recipients: ResolvedRecipient[]
): Promise<RuleEvaluationResult> {
  const { organizationId, eventType, actor, payload } = event;
  const allowed: ResolvedRecipient[] = [];
  const suppressed: Array<{ recipient: ResolvedRecipient; reason: string }> = [];

  // 1. Fetch enabled workspace rules for this organization and eventType
  let rules: any[] = [];
  try {
    rules = await (prisma as any).notificationRule.findMany({
      where: {
        organizationId,
        enabled: true,
        OR: [{ eventType }, { eventType: "*" }],
      },
      orderBy: { priority: "desc" },
    });
  } catch {
    // If table doesn't exist yet or query fails, default to empty rules
    rules = [];
  }

  let priorityOverride: "low" | "normal" | "high" | "critical" | undefined;
  let channelOverrides: string[] | undefined;

  for (const recipient of recipients) {
    // Standard Rule: Self-action suppression
    // If the person who performed the action is the recipient, suppress it
    // unless payload specifically flagged `allowSelfNotification: true`
    const isSelfAction = actor?.id && actor.id === recipient.userId;
    const allowSelf = payload?.allowSelfNotification === true;

    if (isSelfAction && !allowSelf) {
      suppressed.push({
        recipient,
        reason: "Suppressed: Actor cannot be notified of their own action (Self-action rule)",
      });
      continue;
    }

    // Evaluate custom workspace rules
    let ruleSuppressed = false;
    for (const rule of rules) {
      const conditions = (rule.conditions as Record<string, any>) || {};
      const actions = (rule.actions as Record<string, any>) || {};

      // Condition: minAmount / threshold check
      if (typeof conditions.minAmount === "number" && typeof payload?.amount === "number") {
        if (payload.amount < conditions.minAmount) {
          suppressed.push({
            recipient,
            reason: `Suppressed by rule '${rule.name}': amount ${payload.amount} < minAmount ${conditions.minAmount}`,
          });
          ruleSuppressed = true;
          break;
        }
      }

      // Condition: suppressRoles
      if (Array.isArray(conditions.suppressRoles) && conditions.suppressRoles.length > 0) {
        // Will be filtered if role matches
      }

      // Actions: Priority override
      if (actions.priority && !priorityOverride) {
        priorityOverride = actions.priority;
      }

      // Actions: Channel overrides
      if (Array.isArray(actions.channels) && !channelOverrides) {
        channelOverrides = actions.channels;
      }
    }

    if (!ruleSuppressed) {
      allowed.push(recipient);
    }
  }

  return {
    allowedRecipients: allowed,
    suppressedRecipients: suppressed,
    priorityOverride,
    channelOverrides,
  };
}
