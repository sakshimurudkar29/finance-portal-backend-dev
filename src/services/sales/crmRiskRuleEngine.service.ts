import { prisma } from "../../lib/prisma";
import {
  ProposalRiskLevel,
  ProposalApprovalRequirement,
  ProposalRiskCategory,
  RiskEvaluationResult,
} from "../../contracts/salesProposal.contract";

export class CrmRiskRuleEngineService {
  private static FINANCIAL_FIELDS = new Set([
    "mrr", "arr", "amount", "budget", "creditlimit", "price", "revenue", "salary", "dealvalue"
  ]);

  private static STAGE_FIELDS = new Set([
    "stage", "pipelinestage", "status", "dealstage", "leadstatus"
  ]);

  private static OWNERSHIP_FIELDS = new Set([
    "ownerid", "assignedtoid", "leadownerid", "accountmanagerid"
  ]);

  private static LIFECYCLE_FIELDS = new Set([
    "lifecyclestate", "lifecyclestage", "isconverted", "deletedat", "archivedat", "churnedat"
  ]);

  private static SENSITIVE_FIELDS = new Set([
    "taxid", "bankaccount", "ssn", "billingaddress", "compliancestatus", "identitynumber"
  ]);

  /**
   * Evaluates the risk and approval requirement for a proposed CRM field change
   */
  static async evaluateRisk(
    organizationId: string,
    targetEntityType: string,
    fieldName: string,
    proposedValue: any,
    currentValue?: any,
    confidence?: number,
    explicitCategory?: ProposalRiskCategory
  ): Promise<RiskEvaluationResult> {
    const normalizedField = fieldName.toLowerCase().replace(/[^a-z0-9]/g, "");
    const normalizedEntity = targetEntityType.toUpperCase();

    // 1. Check for tenant-specific CrmApprovalRule override
    const customRule = await prisma.crmApprovalRule.findFirst({
      where: {
        organizationId,
        isActive: true,
        OR: [
          { targetEntityType: normalizedEntity, fieldName: fieldName },
          { targetEntityType: normalizedEntity, fieldName: "*" },
          { targetEntityType: "*", fieldName: fieldName },
          { targetEntityType: "*", fieldName: "*" },
        ],
      },
      orderBy: [
        // prioritize exact entity & exact field first
        { targetEntityType: "desc" },
        { fieldName: "desc" },
      ],
    });

    const isDestructive = this.checkIfDestructive(currentValue, proposedValue, normalizedField);

    if (customRule) {
      let requirement = customRule.approvalRequirement as ProposalApprovalRequirement;

      // If custom rule is AUTO_APPLY but confidence is below threshold, escalate to REQUIRES_APPROVAL
      if (requirement === "AUTO_APPLY" && customRule.minConfidenceAutoApply !== null && customRule.minConfidenceAutoApply !== undefined) {
        if (confidence === null || confidence === undefined || confidence < customRule.minConfidenceAutoApply) {
          requirement = "REQUIRES_APPROVAL";
        }
      }

      // If destructive and requirement was AUTO_APPLY, escalate to REQUIRES_APPROVAL
      if (isDestructive && requirement === "AUTO_APPLY") {
        requirement = "REQUIRES_APPROVAL";
      }

      const inferredCategory = explicitCategory || this.categorizeField(normalizedField);

      return {
        riskLevel: customRule.riskLevel as ProposalRiskLevel,
        riskCategory: inferredCategory,
        approvalRequirement: requirement,
        ruleApplied: `Custom Rule: ${customRule.id} (${customRule.targetEntityType}.${customRule.fieldName})`,
        isDestructive,
        requiresHumanVerification: requirement !== "AUTO_APPLY",
      };
    }

    // 2. Default Built-in Rules
    const riskCategory = explicitCategory || this.categorizeField(normalizedField);
    let riskLevel: ProposalRiskLevel = "LOW";
    let approvalRequirement: ProposalApprovalRequirement = "REQUIRES_APPROVAL";

    switch (riskCategory) {
      case "FINANCIAL":
        riskLevel = "HIGH";
        approvalRequirement = "REQUIRES_APPROVAL";
        break;

      case "STAGE_CHANGE":
        riskLevel = isDestructive ? "HIGH" : "MEDIUM";
        approvalRequirement = "REQUIRES_APPROVAL";
        break;

      case "OWNERSHIP":
        riskLevel = "MEDIUM";
        approvalRequirement = "REQUIRES_APPROVAL";
        break;

      case "LIFECYCLE":
        riskLevel = "HIGH";
        approvalRequirement = "REQUIRES_APPROVAL";
        break;

      case "SENSITIVE_DATA":
        riskLevel = "HIGH";
        approvalRequirement = "REQUIRES_APPROVAL";
        break;

      case "METADATA":
      default:
        // Metadata fields: if non-destructive and confidence >= 0.90, can auto-apply
        if (!isDestructive && confidence !== null && confidence !== undefined && confidence >= 0.90) {
          riskLevel = "LOW";
          approvalRequirement = "AUTO_APPLY";
        } else if (!isDestructive) {
          riskLevel = "LOW";
          approvalRequirement = "REQUIRES_APPROVAL";
        } else {
          riskLevel = "MEDIUM";
          approvalRequirement = "REQUIRES_APPROVAL";
        }
        break;
    }

    return {
      riskLevel,
      riskCategory,
      approvalRequirement,
      ruleApplied: `Default Policy: ${riskCategory}`,
      isDestructive,
      requiresHumanVerification: approvalRequirement !== "AUTO_APPLY",
    };
  }

  private static categorizeField(normalizedField: string): ProposalRiskCategory {
    if (this.FINANCIAL_FIELDS.has(normalizedField)) return "FINANCIAL";
    if (this.STAGE_FIELDS.has(normalizedField)) return "STAGE_CHANGE";
    if (this.OWNERSHIP_FIELDS.has(normalizedField)) return "OWNERSHIP";
    if (this.LIFECYCLE_FIELDS.has(normalizedField)) return "LIFECYCLE";
    if (this.SENSITIVE_FIELDS.has(normalizedField)) return "SENSITIVE_DATA";
    return "METADATA";
  }

  private static checkIfDestructive(currentValue: any, proposedValue: any, normalizedField: string): boolean {
    // Overwriting existing value with null/undefined/empty string is destructive
    if (currentValue !== null && currentValue !== undefined && currentValue !== "" && (proposedValue === null || proposedValue === undefined || proposedValue === "")) {
      return true;
    }

    // Changing stage to LOST, CHURNED, CANCELLED, DEAD is destructive
    if (this.STAGE_FIELDS.has(normalizedField) && typeof proposedValue === "string") {
      const lowerVal = proposedValue.toLowerCase();
      if (lowerVal.includes("lost") || lowerVal.includes("churn") || lowerVal.includes("cancel") || lowerVal.includes("dead")) {
        return true;
      }
    }

    // Significant drop in financial value (> 30% reduction)
    if (this.FINANCIAL_FIELDS.has(normalizedField) && typeof currentValue === "number" && typeof proposedValue === "number") {
      if (currentValue > 0 && proposedValue < currentValue * 0.7) {
        return true;
      }
    }

    return false;
  }
}
