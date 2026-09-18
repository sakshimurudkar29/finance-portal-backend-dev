import { prisma } from "../lib/prisma";

export class IdentityResolutionService {
  /**
   * Links an anonymous session to a specific lead, but only if consent is granted.
   */
  public async linkSessionToLead(sessionId: string, leadId: string, consentGranted: boolean): Promise<void> {
    if (!consentGranted) {
      throw new Error("Consent not granted for identity resolution");
    }

    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
    });

    if (!lead) {
      throw new Error("Lead not found");
    }

    // In a real application, we'd update a session tracker model.
    // Here we'll append a note or activity to prove identity resolution occurred.
    await prisma.leadActivity.create({
      data: {
        leadId,
        type: "UPDATED",
        message: `Anonymous session linked successfully. Session ID: ${sessionId}`,
      },
    });
  }
}

export const identityResolutionService = new IdentityResolutionService();
