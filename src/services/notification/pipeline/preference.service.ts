import { prisma } from "../../../lib/prisma";
import {
  NotificationEventEnvelope,
  NotificationChannel,
} from "../../../contracts/notificationEvent.contract";
import { ResolvedRecipient } from "./recipient.service";
import { PriorityResolution } from "./priority.service";

export interface RecipientDeliveryPlan {
  recipient: ResolvedRecipient;
  activeChannels: NotificationChannel[];
  inQuietHours: boolean;
  dndActive: boolean;
  suppressed: boolean;
  reason?: string;
}

function deriveCategory(event: NotificationEventEnvelope): string {
  if (event.metadata?.category) return String(event.metadata.category).toUpperCase();
  return event.aggregateType.toUpperCase();
}

function isCurrentTimeInQuietHours(startTime?: string | null, endTime?: string | null): boolean {
  if (!startTime || !endTime) return false;
  try {
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    const [startH, startM] = startTime.split(":").map(Number);
    const [endH, endM] = endTime.split(":").map(Number);
    const startMinutes = startH * 60 + startM;
    const endMinutes = endH * 60 + endM;

    if (startMinutes <= endMinutes) {
      return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
    } else {
      // Over midnight (e.g. 22:00 to 07:00)
      return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
    }
  } catch {
    return false;
  }
}

/**
 * Preference Service:
 * Evaluates recipient-level notification preferences, quiet hours, and DND status.
 */
export async function evaluatePreferences(
  event: NotificationEventEnvelope,
  recipients: ResolvedRecipient[],
  priorityInfo: PriorityResolution,
  ruleChannelOverrides?: string[]
): Promise<RecipientDeliveryPlan[]> {
  const category = deriveCategory(event);
  const plans: RecipientDeliveryPlan[] = [];

  for (const recipient of recipients) {
    let prefRecord: any = null;
    try {
      prefRecord = await (prisma as any).notificationPreference.findUnique({
        where: {
          organizationId_userId_category: {
            organizationId: event.organizationId,
            userId: recipient.userId,
            category,
          },
        },
      });
    } catch {
      // Fallback
    }

    const dnd = prefRecord?.dnd === true;
    const inQuietHours = isCurrentTimeInQuietHours(
      prefRecord?.quietHoursStart,
      prefRecord?.quietHoursEnd
    );

    // DND check: if DND is active and not critical, suppress all channels
    if (dnd && !priorityInfo.bypassQuietHours) {
      plans.push({
        recipient,
        activeChannels: [],
        inQuietHours,
        dndActive: true,
        suppressed: true,
        reason: "User has Do Not Disturb (DND) active",
      });
      continue;
    }

    // Determine channels
    const channelsConfig = prefRecord?.channels as Record<string, boolean> | undefined;
    const activeChannels: NotificationChannel[] = [];

    if (ruleChannelOverrides && ruleChannelOverrides.length > 0) {
      // If rule specifically overrides channels
      for (const ch of ruleChannelOverrides) {
        if (ch === "IN_APP" || ch === "EMAIL" || ch === "PUSH" || ch === "WHATSAPP") {
          activeChannels.push(ch as NotificationChannel);
        }
      }
    } else {
      // Check user preferences
      // Default inApp: true, email: false, push: false, whatsapp: false
      const inAppAllowed = channelsConfig?.inApp !== false; // default true
      const emailAllowed = channelsConfig?.email === true;
      const pushAllowed = channelsConfig?.push === true;
      const whatsappAllowed = channelsConfig?.whatsapp === true;

      if (inAppAllowed) activeChannels.push("IN_APP");
      if (emailAllowed) activeChannels.push("EMAIL");
      if (pushAllowed) activeChannels.push("PUSH");
      if (whatsappAllowed) activeChannels.push("WHATSAPP");
    }

    // Quiet hours check: if in quiet hours and not critical, suppress sound or non-inApp
    if (inQuietHours && !priorityInfo.bypassQuietHours) {
      // In quiet hours, only in-app is allowed silently, external channels deferred
      const filteredChannels = activeChannels.filter((ch) => ch === "IN_APP");
      plans.push({
        recipient,
        activeChannels: filteredChannels,
        inQuietHours: true,
        dndActive: false,
        suppressed: filteredChannels.length === 0,
        reason: filteredChannels.length === 0 ? "Suppressed by Quiet Hours" : undefined,
      });
      continue;
    }

    plans.push({
      recipient,
      activeChannels,
      inQuietHours: false,
      dndActive: false,
      suppressed: activeChannels.length === 0,
      reason: activeChannels.length === 0 ? "All delivery channels disabled by user" : undefined,
    });
  }

  return plans;
}
