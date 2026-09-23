import { NotificationEventEnvelope } from "../../../contracts/notificationEvent.contract";

/**
 * Extracts actor name safely with fallback.
 */
export function getActorName(event: NotificationEventEnvelope, fallback = "Someone"): string {
  return event.actor?.name || fallback;
}

/**
 * Extracts entity title or name across various inconsistent payload schemas.
 */
export function getEntityTitle(event: NotificationEventEnvelope, fallback = "Untitled"): string {
  const payload = event.payload;
  if (!payload || typeof payload !== "object") return fallback;

  return (
    payload.leadName ||
    payload.dealName ||
    payload.taskTitle ||
    payload.meetingTitle ||
    payload.milestoneTitle ||
    payload.title ||
    payload.name ||
    fallback
  );
}

/**
 * Extracts amount safely with fallback.
 */
export function getAmount(event: NotificationEventEnvelope, fallback = 0): number | string {
  const payload = event.payload;
  if (!payload || typeof payload !== "object") return fallback;
  return payload.amount !== undefined && payload.amount !== null ? payload.amount : fallback;
}

/**
 * Formats currency amount compatible with existing behavior.
 */
export function formatAmount(amount: number | string, symbol = "$"): string {
  return `${symbol}${amount}`;
}

/**
 * Standard email HTML template builder (preserves existing delivery worker layout).
 */
export function buildStandardEmailHtml(
  title: string,
  message: string,
  deepLink?: string | null
): string {
  const actionHtml = deepLink
    ? `<p style="margin-top: 16px;"><a href="${deepLink}" style="background-color: #2563eb; color: #ffffff; padding: 8px 16px; border-radius: 4px; text-decoration: none;">View Details</a></p>`
    : "";

  return `
    <h2>${title}</h2>
    <p>${message}</p>
    ${actionHtml}
    <hr style="margin-top: 24px; border: 0; border-top: 1px solid #e5e7eb;" />
    <p style="color: #6b7280; font-size: 12px;">Zyoris Platform Notification</p>
  `;
}

/**
 * Default text formatter for WhatsApp notifications.
 */
export function buildDefaultWhatsAppText(
  title: string,
  message: string,
  deepLink?: string | null
): string {
  return `${title}: ${message}${deepLink ? `\nView: ${deepLink}` : ""}`;
}

/**
 * Default push notification structure.
 */
export function buildDefaultPushContent(
  title: string,
  message: string,
  deepLink?: string | null
): { title: string; body: string; deepLink?: string } {
  return {
    title,
    body: message,
    ...(deepLink ? { deepLink } : {}),
  };
}
