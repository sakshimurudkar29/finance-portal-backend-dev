import { PrismaClient, ProposalStatus, ProposalRiskLevel } from '@prisma/client';
import { prisma } from '../../lib/prisma';

export class AIProposalsService {
  /**
   * Creates a new CRM update proposal
   */
  static async createProposal(data: {
    organizationId: string;
    targetEntityType: string;
    targetEntityId: string;
    fieldChanges: any;
    evidenceIds: string[];
    riskLevel: ProposalRiskLevel;
    rationale: string;
  }) {
    // If it's LOW risk and auto-apply is enabled (could check org settings), we might auto-approve.
    // For now, let's just create it as PENDING.
    
    return await prisma.crmUpdateProposal.create({
      data: {
        ...data,
        status: ProposalStatus.PENDING,
      },
    });
  }

  /**
   * Lists all proposals for an organization
   */
  static async listProposals(organizationId: string, status?: ProposalStatus) {
    return await prisma.crmUpdateProposal.findMany({
      where: {
        organizationId,
        ...(status ? { status } : {}),
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  /**
   * Approves a proposal and applies the changes to the target entity
   */
  static async approveProposal(proposalId: string, userId: string, organizationId: string) {
    return await prisma.$transaction(async (tx) => {
      const proposal = await tx.crmUpdateProposal.findUnique({
        where: { id: proposalId, organizationId },
      });

      if (!proposal) {
        throw new Error('Proposal not found');
      }

      if (proposal.status !== ProposalStatus.PENDING) {
        throw new Error('Proposal is not in PENDING status');
      }

      // Apply changes based on entity type
      const changes = proposal.fieldChanges as any;
      const entityId = proposal.targetEntityId;

      switch (proposal.targetEntityType.toUpperCase()) {
        case 'CUSTOMER':
          await tx.customer.update({
            where: { id: entityId },
            data: changes,
          });
          break;
        case 'DEAL':
          await tx.deal.update({
            where: { id: entityId },
            data: changes,
          });
          break;
        case 'CONTACT':
          await tx.contact.update({
            where: { id: entityId },
            data: changes,
          });
          break;
        case 'TASK':
          await tx.task.update({
            where: { id: entityId },
            data: changes,
          });
          break;
        default:
          throw new Error(`Unsupported entity type: ${proposal.targetEntityType}`);
      }

      // Mark as approved and applied
      const updatedProposal = await tx.crmUpdateProposal.update({
        where: { id: proposalId },
        data: {
          status: ProposalStatus.APPLIED, // APPLIED to indicate it has been executed
          reviewedById: userId,
          reviewedAt: new Date(),
        },
      });

      return updatedProposal;
    });
  }

  /**
   * Rejects a proposal without applying changes
   */
  static async rejectProposal(proposalId: string, userId: string, organizationId: string) {
    return await prisma.crmUpdateProposal.update({
      where: { id: proposalId, organizationId, status: ProposalStatus.PENDING },
      data: {
        status: ProposalStatus.REJECTED,
        reviewedById: userId,
        reviewedAt: new Date(),
      },
    });
  }
}
