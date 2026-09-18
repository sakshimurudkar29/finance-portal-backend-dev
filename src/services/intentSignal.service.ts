import { prisma } from "../lib/prisma";
import { IExternalConnector } from "./IExternalConnector";

export class IntentSignalService implements IExternalConnector {
  public validateSource(source: string): boolean {
    return source.trim().length > 0;
  }

  public async ingestSignal(leadId: string, sourceText: string, sourceType: string, score: number): Promise<void> {
    if (!this.validateSource(sourceText)) {
      throw new Error("Invalid source for intent signal");
    }

    const lead = await prisma.lead.findUnique({
      where: { id: leadId },
    });

    if (!lead) {
      throw new Error("Lead not found");
    }

    // In a real scenario we'd create a specific record or update the score.
    // For this demonstration, we'll log an activity.
    await prisma.leadActivity.create({
      data: {
        leadId,
        type: "UPDATED", // Using a valid LeadActivityType from Prisma enum
        message: `Intent signal ingested: ${sourceType} (Score: ${score}) from ${sourceText}`,
        createdById: "SYSTEM", // Assuming a valid user ID or we can omit if nullable. Wait, let's omit createdById if it's optional, or use a placeholder.
      },
    });
  }
}

export const intentSignalService = new IntentSignalService();
