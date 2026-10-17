export type ProposalRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export type ProposalApprovalRequirement = 'AUTO_APPLY' | 'REQUIRES_APPROVAL' | 'BLOCKED';

export type ProposalRiskCategory = 
  | 'FINANCIAL' 
  | 'STAGE_CHANGE' 
  | 'OWNERSHIP' 
  | 'LIFECYCLE' 
  | 'SENSITIVE_DATA' 
  | 'METADATA';

export type ProposalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'APPLIED' | 'CANCELLED';

export type TargetEntityType = 'CUSTOMER' | 'DEAL' | 'CONTACT' | 'COMPANY' | 'LEAD' | string;

export interface CreateProposalDTO {
  targetEntityType: string;
  targetEntityId: string;
  field: string;
  currentValue?: any;
  proposedValue?: any;
  fieldChanges?: Record<string, { oldValue?: any; newValue?: any }>;
  confidence?: number;
  rationale: string;
  evidenceIds?: string[];
  triggeringSignal?: string;
  source?: string;
  riskCategory?: ProposalRiskCategory;
}

export interface RiskEvaluationResult {
  riskLevel: ProposalRiskLevel;
  riskCategory: ProposalRiskCategory;
  approvalRequirement: ProposalApprovalRequirement;
  ruleApplied: string;
  isDestructive: boolean;
  requiresHumanVerification: boolean;
}

export interface CrmApprovalRuleConfig {
  id?: string;
  targetEntityType: string;
  fieldName: string;
  riskLevel: ProposalRiskLevel;
  approvalRequirement: ProposalApprovalRequirement;
  minConfidenceAutoApply?: number | null;
  isActive: boolean;
  description?: string;
}

export interface ApproveProposalDTO {
  userId: string;
  notes?: string;
}

export interface RejectProposalDTO {
  userId: string;
  reason: string;
}

export interface ApplyProposalDTO {
  userId: string;
  force?: boolean;
}

export interface ProposalQueryFilter {
  targetEntityType?: string;
  targetEntityId?: string;
  status?: ProposalStatus;
  riskLevel?: ProposalRiskLevel;
  riskCategory?: string;
  approvalRequirement?: ProposalApprovalRequirement;
  limit?: number;
  offset?: number;
}
