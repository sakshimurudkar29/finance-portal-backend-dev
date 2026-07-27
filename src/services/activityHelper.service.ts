// Helper to resolve entity from invoice -> deal -> lead for timeline activity logging
import { prisma } from "../lib/prisma";

export async function resolveInvoiceEntity(
  invoiceId: string,
  organizationId: string
): Promise<{ entityType: "LEAD" | "DEAL" | "CONTACT"; entityId: string } | null> {
  try {
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, organizationId },
      select: { dealId: true },
    });

    if (!invoice || !invoice.dealId) return null;

    const deal = await prisma.deal.findFirst({
      where: { id: invoice.dealId, organizationId },
      select: { leadId: true, contactId: true },
    });

    if (!deal) return null;

    if (deal.leadId) {
      return { entityType: "LEAD", entityId: deal.leadId };
    }

    if (deal.contactId) {
      return { entityType: "CONTACT", entityId: deal.contactId };
    }

    // Fallback to deal-level activity
    return { entityType: "DEAL", entityId: invoice.dealId };
  } catch {
    return null;
  }
}
