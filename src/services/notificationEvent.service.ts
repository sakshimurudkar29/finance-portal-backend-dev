import { createNotification } from "./notification.service";

// NotificationEventService: the single entry point every module should call
// instead of createNotification() directly. Each method pre-fills the
// category/action/priority/deepLink for its domain so callers don't have to
// know those conventions, and so the shape stays consistent across modules.

interface Actor {
  id?: string;
  name?: string;
  avatar?: string;
}

function actorFields(actor?: Actor) {
  return {
    actorId: actor?.id,
    actorName: actor?.name,
    actorAvatar: actor?.avatar,
  };
}

// ---------------------------------------------------------------------------
// LEAD
// ---------------------------------------------------------------------------

export async function notifyLeadCreated(params: {
  organizationId: string;
  userId: string;
  leadId: string;
  leadName: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "New lead created",
    message: `${params.leadName} was added as a new lead`,
    type: "INFO",
    priority: "normal",
    category: "LEAD",
    action: "CREATED",
    entityType: "LEAD",
    entityId: params.leadId,
    ...actorFields(params.actor),
  });
}

export async function notifyLeadAssigned(params: {
  organizationId: string;
  userId: string;
  leadId: string;
  leadName: string;
  actor?: Actor;
  message?: string;
  metadata?: Record<string, any>;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Lead assigned to you",
    message:
      params.message ??
      (params.actor?.name
        ? `${params.actor.name} assigned you the lead ${params.leadName}`
        : `You were assigned the lead ${params.leadName}`),
    type: "INFO",
    priority: "normal",
    category: "LEAD",
    action: "ASSIGNED",
    entityType: "LEAD",
    entityId: params.leadId,
    metadata: params.metadata,
    ...actorFields(params.actor),
  });
}

export async function notifyLeadConverted(params: {
  organizationId: string;
  userId: string;
  leadId: string;
  leadName: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Lead converted",
    message: `${params.leadName} was converted`,
    type: "SUCCESS",
    priority: "normal",
    category: "LEAD",
    action: "UPDATED",
    entityType: "LEAD",
    entityId: params.leadId,
    metadata: { converted: true },
    ...actorFields(params.actor),
  });
}

// ---------------------------------------------------------------------------
// MESSAGES (WhatsApp / Email) — grouping handled by callers via groupKey
// ---------------------------------------------------------------------------

export async function notifyWhatsappMessageReceived(params: {
  organizationId: string;
  userId: string;
  conversationId: string;
  senderName: string;
  messagePreview: string;
  groupKey: string; // e.g. chat_conv_9821
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: `New WhatsApp message from ${params.senderName}`,
    message: params.messagePreview,
    type: "INFO",
    priority: "normal",
    category: "WHATSAPP",
    action: "RECEIVED",
    entityType: "CONVERSATION",
    entityId: params.conversationId,
    groupKey: params.groupKey,
    ...actorFields(params.actor),
  });
}

export async function notifyConversationAssigned(params: {
  organizationId: string;
  userId: string;
  conversationId: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Conversation assigned to you",
    message: params.actor?.name
      ? `${params.actor.name} assigned you a WhatsApp conversation`
      : "You were assigned a WhatsApp conversation",
    type: "INFO",
    priority: "normal",
    category: "WHATSAPP",
    action: "ASSIGNED",
    entityType: "CONVERSATION",
    entityId: params.conversationId,
    ...actorFields(params.actor),
  });
}

export async function notifyEmailReceived(params: {
  organizationId: string;
  userId: string;
  emailId: string;
  fromAddress: string;
  subjectPreview: string;
  groupKey?: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: `New email from ${params.fromAddress}`,
    message: params.subjectPreview,
    type: "INFO",
    priority: "normal",
    category: "EMAIL",
    action: "RECEIVED",
    entityType: "EMAIL",
    entityId: params.emailId,
    groupKey: params.groupKey,
    ...actorFields(params.actor),
  });
}

// ---------------------------------------------------------------------------
// DEALS
// ---------------------------------------------------------------------------

export async function notifyDealWon(params: {
  organizationId: string;
  userId: string;
  dealId: string;
  dealName: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Deal won 🎉",
    message: `${params.dealName} was marked as won`,
    type: "SUCCESS",
    priority: "critical",
    category: "DEAL",
    action: "WON",
    entityType: "DEAL",
    entityId: params.dealId,
    ...actorFields(params.actor),
  });
}

export async function notifyDealAssigned(params: {
  organizationId: string;
  userId: string;
  dealId: string;
  dealName: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "New deal assigned",
    message: params.actor?.name
      ? `${params.actor.name} assigned you the deal "${params.dealName}"`
      : `You were assigned the deal "${params.dealName}"`,
    type: "INFO",
    priority: "normal",
    category: "DEAL",
    action: "ASSIGNED",
    entityType: "DEAL",
    entityId: params.dealId,
    ...actorFields(params.actor),
  });
}

export async function notifyDealLost(params: {
  organizationId: string;
  userId: string;
  dealId: string;
  dealName: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Deal lost",
    message: `${params.dealName} was marked as lost`,
    type: "WARNING",
    priority: "critical",
    category: "DEAL",
    action: "LOST",
    entityType: "DEAL",
    entityId: params.dealId,
    ...actorFields(params.actor),
  });
}

export async function notifyDealStageChanged(params: {
  organizationId: string;
  userId: string;
  dealId: string;
  dealName: string;
  newStage: string;
  actor?: Actor;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Deal stage updated",
    message: `${params.dealName} moved to ${params.newStage}`,
    type: "INFO",
    priority: "normal",
    category: "DEAL",
    action: "UPDATED",
    entityType: "DEAL",
    entityId: params.dealId,
    metadata: { newStage: params.newStage },
    ...actorFields(params.actor),
  });
}

// ---------------------------------------------------------------------------
// TASKS & CALENDAR
// ---------------------------------------------------------------------------

export async function notifyTaskAssigned(params: {
  organizationId: string;
  userId: string;
  taskId: string;
  taskTitle: string;
  actor?: Actor;
  message?: string;
  metadata?: Record<string, any>;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Task assigned to you",
    message:
      params.message ??
      (params.actor?.name
        ? `${params.actor.name} assigned you the task "${params.taskTitle}"`
        : `You were assigned the task "${params.taskTitle}"`),
    type: "INFO",
    priority: "normal",
    category: "TASK",
    action: "ASSIGNED",
    entityType: "TASK",
    entityId: params.taskId,
    metadata: params.metadata,
    ...actorFields(params.actor),
  });
}

export async function notifyTaskDue(params: {
  organizationId: string;
  userId: string;
  taskId: string;
  taskTitle: string;
  overdue?: boolean;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: params.overdue ? "Task overdue" : "Task due soon",
    message: `"${params.taskTitle}" is ${params.overdue ? "overdue" : "due soon"}`,
    type: params.overdue ? "ERROR" : "WARNING",
    priority: params.overdue ? "critical" : "reminder",
    category: "TASK",
    action: "REMINDER",
    entityType: "TASK",
    entityId: params.taskId,
  });
}

export async function notifyMeetingReminder(params: {
  organizationId: string;
  userId: string;
  meetingId: string;
  meetingTitle: string;
  minutesUntil: number;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Meeting starting soon",
    message: `"${params.meetingTitle}" starts in ${params.minutesUntil} minutes`,
    type: "WARNING",
    priority: params.minutesUntil <= 10 ? "critical" : "reminder",
    category: "CALENDAR",
    action: "REMINDER",
    entityType: "MEETING",
    entityId: params.meetingId,
  });
}

// ---------------------------------------------------------------------------
// PAYMENTS
// ---------------------------------------------------------------------------

export async function notifyPaymentReceived(params: {
  organizationId: string;
  userId: string;
  paymentId: string;
  amountLabel: string;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Payment received",
    message: `Payment of ${params.amountLabel} was received`,
    type: "SUCCESS",
    priority: "normal",
    category: "PAYMENT",
    action: "RECEIVED",
    entityType: "PAYMENT",
    entityId: params.paymentId,
  });
}

export async function notifyPaymentFailed(params: {
  organizationId: string;
  userId: string;
  paymentId: string;
  amountLabel: string;
  reason?: string;
}) {
  return createNotification({
    organizationId: params.organizationId,
    userId: params.userId,
    title: "Payment failed",
    message: params.reason
      ? `Payment of ${params.amountLabel} failed: ${params.reason}`
      : `Payment of ${params.amountLabel} failed`,
    type: "ERROR",
    priority: "critical",
    category: "PAYMENT",
    action: "FAILED",
    entityType: "PAYMENT",
    entityId: params.paymentId,
    metadata: params.reason ? { reason: params.reason } : undefined,
  });
}