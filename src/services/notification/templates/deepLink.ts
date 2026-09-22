/**
 * Centralized deep-link registry for consistent cross-module redirects.
 */
export const ENTITY_DEEP_LINKS: Record<string, (entityId: string) => string> = {
  LEAD: (id) => `/crm/leads/${id}`,
  DEAL: (id) => `/crm/deals/${id}`,
  TASK: (id) => `/tasks/${id}`,
  MEETING: (id) => `/meetings/${id}`,
  CALL: (id) => `/calls/${id}`,
  EMAIL: (id) => `/communications/emails/${id}`,
  WHATSAPP: (id) => `/inbox/conversations/${id}`,
  INVOICE: (id) => `/finance/invoices/${id}`,
  PAYMENT: (id) => `/finance/payments/${id}`,
  PROJECT: (id) => `/projects/${id}`,
  SYSTEM: () => `/settings`,
  CONTACT: (id) => `/crm/contacts/${id}`,
  COMPANY: (id) => `/crm/companies/${id}`,
  DOCUMENT: (id) => `/documents/${id}`,
  CONVERSATION: (id) => `/inbox/conversations/${id}`,
  COMMUNICATION: (id) => `/inbox/conversations/${id}`,
  MARKETING: () => `/marketing`,
  CAMPAIGN: () => `/marketing`,
};

export function resolveDeepLink(
  aggregateType?: string,
  aggregateId?: string,
  explicitLink?: string
): string | null {
  if (explicitLink) return explicitLink;
  if (!aggregateType || !aggregateId) return null;
  const builder = ENTITY_DEEP_LINKS[aggregateType.toUpperCase()];
  return builder ? builder(aggregateId) : null;
}
