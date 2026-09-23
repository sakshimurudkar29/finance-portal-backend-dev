import { prisma } from "../../lib/prisma";
import { createAuditLog } from "../rbac/auditLog.service";
import { CrmRiskRuleEngineService } from "./crmRiskRuleEngine.service";
import {
  CreateProposalDTO,
  ProposalQueryFilter,
  ProposalStatus,
  ProposalApprovalRequirement,
  ProposalRiskLevel,
  CrmApprovalRuleConfig,
} from "../../contracts/salesProposal.contract";

export class CrmUpdateProposalService {
  /**
   * Propose a new CRM update with automated risk evaluation and conditional auto-apply
   */
  static async createProposal(organizationId: string, dto: CreateProposalDTO, creatorUserId?: string) {
    const normalizedEntity = dto.targetEntityType.toUpperCase();

    // 1. Fetch current target entity to verify existence and extract currentValue
    const currentEntity = await this.fetchTargetEntity(organizationId, normalizedEntity, dto.targetEntityId);
    if (!currentEntity) {
      throw new Error(`Target entity ${normalizedEntity} with ID ${dto.targetEntityId} not found in this organization`);
    }

    const currentValue = dto.currentValue !== undefined ? dto.currentValue : (currentEntity as any)[dto.field];

    // 2. Evaluate Risk and Approval Requirements
    const riskEval = await CrmRiskRuleEngineService.evaluateRisk(
      organizationId,
      normalizedEntity,
      dto.field,
      dto.proposedValue,
      currentValue,
      dto.confidence,
      dto.riskCategory
    );

    const fieldChanges = dto.fieldChanges || {
      [dto.field]: {
        oldValue: currentValue,
        newValue: dto.proposedValue,
      },
    };

    // 3. If evaluated as AUTO_APPLY, execute atomically in transaction
    if (riskEval.approvalRequirement === "AUTO_APPLY") {
      return await prisma.$transaction(async (tx) => {
        // Apply mutation directly to the target entity
        await this.applyEntityMutation(tx, normalizedEntity, dto.targetEntityId, dto.field, dto.proposedValue);

        const proposal = await tx.crmUpdateProposal.create({
          data: {
            organizationId,
            targetEntityType: normalizedEntity,
            targetEntityId: dto.targetEntityId,
            field: dto.field,
            currentValue: currentValue !== undefined ? (currentValue as any) : undefined,
            proposedValue: dto.proposedValue as any,
            fieldChanges: fieldChanges as any,
            confidence: dto.confidence,
            riskLevel: riskEval.riskLevel,
            riskCategory: riskEval.riskCategory,
            approvalRequirement: riskEval.approvalRequirement,
            rationale: dto.rationale,
            evidenceIds: dto.evidenceIds || [],
            triggeringSignal: dto.triggeringSignal,
            source: dto.source || "SYSTEM_AUTO_APPLY",
            status: "APPLIED" as ProposalStatus,
            appliedById: creatorUserId || "system",
            appliedAt: new Date(),
          },
        });

        await createAuditLog(
          organizationId,
          "CRM_PROPOSAL_AUTO_APPLIED",
          {
            proposalId: proposal.id,
            targetEntityType: normalizedEntity,
            targetEntityId: dto.targetEntityId,
            field: dto.field,
            oldValue: currentValue,
            newValue: dto.proposedValue,
            riskLevel: riskEval.riskLevel,
          },
          creatorUserId || "system"
        );

        return proposal;
      });
    }

    // 4. Otherwise, persist as PENDING for human review
    const proposal = await prisma.crmUpdateProposal.create({
      data: {
        organizationId,
        targetEntityType: normalizedEntity,
        targetEntityId: dto.targetEntityId,
        field: dto.field,
        currentValue: currentValue !== undefined ? (currentValue as any) : undefined,
        proposedValue: dto.proposedValue as any,
        fieldChanges: fieldChanges as any,
        confidence: dto.confidence,
        riskLevel: riskEval.riskLevel,
        riskCategory: riskEval.riskCategory,
        approvalRequirement: riskEval.approvalRequirement,
        rationale: dto.rationale,
        evidenceIds: dto.evidenceIds || [],
        triggeringSignal: dto.triggeringSignal,
        source: dto.source || "MANUAL_OR_AI_PROPOSAL",
        status: "PENDING" as ProposalStatus,
      },
    });

    await createAuditLog(
      organizationId,
      "CRM_PROPOSAL_CREATED",
      {
        proposalId: proposal.id,
        targetEntityType: normalizedEntity,
        targetEntityId: dto.targetEntityId,
        field: dto.field,
        riskLevel: riskEval.riskLevel,
        approvalRequirement: riskEval.approvalRequirement,
      },
      creatorUserId
    );

    return proposal;
  }

  /**
   * Approves a pending proposal
   */
  static async approveProposal(proposalId: string, organizationId: string, user: { id: string; role?: string }, notes?: string) {
    const proposal = await prisma.crmUpdateProposal.findFirst({
      where: { id: proposalId, organizationId },
    });

    if (!proposal) {
      throw new Error("Proposal not found");
    }

    if (proposal.status !== "PENDING") {
      throw new Error(`Cannot approve proposal with status ${proposal.status}`);
    }

    if (proposal.approvalRequirement === "BLOCKED") {
      throw new Error("Proposal is BLOCKED by policy and cannot be approved");
    }

    // Role check: Only privileged roles or admins/managers can approve
    const userRole = (user.role || "").toUpperCase();
    const privilegedRoles = ["ADMIN", "SUPER_ADMIN", "MANAGER", "SALES_HEAD", "LEAD"];
    if (userRole && !privilegedRoles.some((r) => userRole.includes(r))) {
      throw new Error("User does not have permission to approve CRM proposals");
    }

    const updated = await prisma.crmUpdateProposal.update({
      where: { id: proposalId },
      data: {
        status: "APPROVED" as ProposalStatus,
        reviewedById: user.id,
        reviewedAt: new Date(),
        rationale: notes ? `${proposal.rationale}\n[Approval Notes]: ${notes}` : proposal.rationale,
      },
    });

    await createAuditLog(
      organizationId,
      "CRM_PROPOSAL_APPROVED",
      {
        proposalId,
        reviewedById: user.id,
        notes,
      },
      user.id
    );

    return updated;
  }

  /**
   * Rejects a pending proposal with required rationale
   */
  static async rejectProposal(proposalId: string, organizationId: string, user: { id: string; role?: string }, reason: string) {
    const proposal = await prisma.crmUpdateProposal.findFirst({
      where: { id: proposalId, organizationId },
    });

    if (!proposal) {
      throw new Error("Proposal not found");
    }

    if (proposal.status !== "PENDING") {
      throw new Error(`Cannot reject proposal with status ${proposal.status}`);
    }

    const updated = await prisma.crmUpdateProposal.update({
      where: { id: proposalId },
      data: {
        status: "REJECTED" as ProposalStatus,
        reviewedById: user.id,
        reviewedAt: new Date(),
        rejectionReason: reason,
      },
    });

    await createAuditLog(
      organizationId,
      "CRM_PROPOSAL_REJECTED",
      {
        proposalId,
        reviewedById: user.id,
        reason,
      },
      user.id
    );

    return updated;
  }

  /**
   * Applies an approved proposal to the CRM entity atomically
   */
  static async applyProposal(proposalId: string, organizationId: string, user: { id: string; role?: string }, force: boolean = false) {
    return await prisma.$transaction(async (tx) => {
      const proposal = await tx.crmUpdateProposal.findFirst({
        where: { id: proposalId, organizationId },
      });

      if (!proposal) {
        throw new Error("Proposal not found");
      }

      // 1. Guard against duplicate application
      if (proposal.status === "APPLIED") {
        throw new Error("Proposal has already been applied");
      }

      // 2. Rejected proposals can NEVER be applied under any circumstances
      if (proposal.status === "REJECTED") {
        throw new Error("Cannot apply a rejected proposal");
      }

      // 3. Cancelled proposals can never be applied
      if (proposal.status === "CANCELLED") {
        throw new Error("Cannot apply a cancelled proposal");
      }

      // 4. Role check for applying proposals: must have privileged role (ADMIN, SUPER_ADMIN, MANAGER, SALES_HEAD, LEAD)
      const userRole = (user.role || "").toUpperCase();
      const privilegedRoles = ["ADMIN", "SUPER_ADMIN", "MANAGER", "SALES_HEAD", "LEAD"];
      if (userRole && !privilegedRoles.some((r) => userRole.includes(r))) {
        throw new Error("User does not have permission to apply CRM proposals");
      }

      // 5. Strict enforcement: Sensitive updates or updates with mandatory approval requirements
      // MUST NEVER be applied using force=true or any other parameter unless formally APPROVED.
      const requiresMandatoryApproval =
        proposal.approvalRequirement === "REQUIRES_APPROVAL" ||
        proposal.approvalRequirement === "BLOCKED" ||
        proposal.riskLevel === "HIGH" ||
        proposal.riskLevel === "MEDIUM";

      if (requiresMandatoryApproval && proposal.status !== "APPROVED") {
        throw new Error(
          `Cannot apply proposal requiring mandatory approval. Sensitive updates (${proposal.riskLevel} risk, approval requirement: ${proposal.approvalRequirement}) must be formally approved before applying. Force parameter cannot bypass mandatory approval.`
        );
      }

      // 6. For non-mandatory approval proposals (e.g. LOW risk eligible for auto-apply),
      // status must still be APPROVED unless force=true is explicitly provided for manual override.
      if (proposal.status !== "APPROVED" && !force) {
        throw new Error(`Proposal must be in APPROVED status to apply (current: ${proposal.status})`);
      }

      // Execute entity mutation
      await this.applyEntityMutation(
        tx,
        proposal.targetEntityType,
        proposal.targetEntityId,
        proposal.field || Object.keys(proposal.fieldChanges as any || {})[0],
        proposal.proposedValue !== null && proposal.proposedValue !== undefined 
          ? proposal.proposedValue 
          : (proposal.fieldChanges as any)?.[proposal.field || ""]?.newValue
      );

      const updated = await tx.crmUpdateProposal.update({
        where: { id: proposalId },
        data: {
          status: "APPLIED" as ProposalStatus,
          appliedById: user.id,
          appliedAt: new Date(),
        },
      });

      await createAuditLog(
        organizationId,
        "CRM_PROPOSAL_APPLIED",
        {
          proposalId,
          targetEntityType: proposal.targetEntityType,
          targetEntityId: proposal.targetEntityId,
          field: proposal.field,
          appliedById: user.id,
        },
        user.id
      );

      return updated;
    });
  }

  /**
   * Cancels a pending proposal
   */
  static async cancelProposal(proposalId: string, organizationId: string, user: { id: string }) {
    const proposal = await prisma.crmUpdateProposal.findFirst({
      where: { id: proposalId, organizationId },
    });

    if (!proposal) {
      throw new Error("Proposal not found");
    }

    if (proposal.status !== "PENDING") {
      throw new Error(`Cannot cancel proposal with status ${proposal.status}`);
    }

    return await prisma.crmUpdateProposal.update({
      where: { id: proposalId },
      data: {
        status: "CANCELLED" as ProposalStatus,
      },
    });
  }

  /**
   * Retrieves a single proposal by ID
   */
  static async getProposalById(proposalId: string, organizationId: string) {
    return await prisma.crmUpdateProposal.findFirst({
      where: { id: proposalId, organizationId },
      include: {
        reviewedBy: {
          select: { id: true, name: true, email: true },
        },
        appliedBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }

  /**
   * Lists proposals with filtering and pagination
   */
  static async listProposals(organizationId: string, filter: ProposalQueryFilter = {}) {
    const where: any = { organizationId };

    if (filter.targetEntityType) where.targetEntityType = filter.targetEntityType.toUpperCase();
    if (filter.targetEntityId) where.targetEntityId = filter.targetEntityId;
    if (filter.status) where.status = filter.status;
    if (filter.riskLevel) where.riskLevel = filter.riskLevel;
    if (filter.riskCategory) where.riskCategory = filter.riskCategory;
    if (filter.approvalRequirement) where.approvalRequirement = filter.approvalRequirement;

    const [items, total] = await Promise.all([
      prisma.crmUpdateProposal.findMany({
        where,
        take: filter.limit || 50,
        skip: filter.offset || 0,
        orderBy: { createdAt: "desc" },
        include: {
          reviewedBy: { select: { id: true, name: true, email: true } },
          appliedBy: { select: { id: true, name: true, email: true } },
        },
      }),
      prisma.crmUpdateProposal.count({ where }),
    ]);

    return { items, total };
  }

  /**
   * Helper: Fetches entity by type and organization
   */
  private static async fetchTargetEntity(organizationId: string, entityType: string, entityId: string) {
    switch (entityType) {
      case "CUSTOMER":
        return await prisma.customer.findFirst({ where: { id: entityId, organizationId } });
      case "DEAL":
        return await prisma.deal.findFirst({ where: { id: entityId, organizationId } });
      case "CONTACT":
        return await prisma.contact.findFirst({ where: { id: entityId, organizationId } });
      case "COMPANY":
        return await prisma.company.findFirst({ where: { id: entityId } });
      case "LEAD":
        return await prisma.lead.findFirst({ where: { id: entityId, organizationId } });
      default:
        return null;
    }
  }

  /**
   * Helper: Applies mutation to entity inside a transaction
   */
  private static async applyEntityMutation(tx: any, entityType: string, entityId: string, field: string, value: any) {
    const updateData = { [field]: value };
    switch (entityType) {
      case "CUSTOMER":
        return await tx.customer.update({ where: { id: entityId }, data: updateData });
      case "DEAL":
        return await tx.deal.update({ where: { id: entityId }, data: updateData });
      case "CONTACT":
        return await tx.contact.update({ where: { id: entityId }, data: updateData });
      case "COMPANY":
        return await tx.company.update({ where: { id: entityId }, data: updateData });
      case "LEAD":
        return await tx.lead.update({ where: { id: entityId }, data: updateData });
      default:
        throw new Error(`Unsupported entity type: ${entityType}`);
    }
  }

  /**
   * Upsert custom approval rule for an organization
   */
  static async upsertApprovalRule(organizationId: string, config: CrmApprovalRuleConfig) {
    const targetEntityType = config.targetEntityType.toUpperCase();
    return await prisma.crmApprovalRule.upsert({
      where: {
        organizationId_targetEntityType_fieldName: {
          organizationId,
          targetEntityType,
          fieldName: config.fieldName,
        },
      },
      update: {
        riskLevel: config.riskLevel,
        approvalRequirement: config.approvalRequirement,
        minConfidenceAutoApply: config.minConfidenceAutoApply,
        isActive: config.isActive !== undefined ? config.isActive : true,
        description: config.description,
      },
      create: {
        organizationId,
        targetEntityType,
        fieldName: config.fieldName,
        riskLevel: config.riskLevel,
        approvalRequirement: config.approvalRequirement,
        minConfidenceAutoApply: config.minConfidenceAutoApply,
        isActive: config.isActive !== undefined ? config.isActive : true,
        description: config.description,
      },
    });
  }

  /**
   * List custom approval rules
   */
  static async listApprovalRules(organizationId: string) {
    return await prisma.crmApprovalRule.findMany({
      where: { organizationId },
      orderBy: [{ targetEntityType: "asc" }, { fieldName: "asc" }],
    });
  }
}
