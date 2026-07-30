import { AppError } from "../shared/error";
import { ErrorCode } from "../shared/error";
import { getLeadById } from "./lead.service";

export async function buildLeadSharePayload(
  organizationId: string,
  userId: string,
  role: string,
  leadId: string
) {
  const lead = await getLeadById(
    organizationId,
    userId,
    role,
    leadId
  );

  if (!lead) {
    throw AppError.notFound(
      "Lead not found.",
      ErrorCode.LEAD_NOT_FOUND
    );
  }

  return {
    lead: {
      id: lead.id,
      name: lead.name,
      phone: lead.phone,
      email: lead.email,
      company: lead.company,
      city: lead.city,
      state: lead.state,
      country: lead.country,
      language: lead.language,
      pinCode: lead.pinCode,
      territory: lead.territory,
      product: lead.product,
      budget: lead.budget,
      source: lead.source,
      status: lead.status,
      createdAt: lead.createdAt,
      updatedAt: lead.updatedAt,
      assignedTo: lead.assignedTo,
      tags: lead.tags,
    },

    notes: lead.notes,

    activities: lead.activities,

    statusHistory: lead.statusHistory,

    assignments: lead.assignments,

    deals: lead.deals,

    followUps: lead.followUps,

    reminders: lead.reminders,

    meetings: lead.meetings,

    tasks: lead.tasks,

    emails: lead.emails,

    whatsappConversations:
      lead.whatsappConversations,
  };
}