export type OutreachChannel = 'EMAIL' | 'WHATSAPP' | 'CALL_SCRIPT' | 'LINKEDIN';

export type OutreachTone = 'PROFESSIONAL' | 'CASUAL' | 'PERSUASIVE' | 'URGENT';

export type OutreachDraftStatus = 'DRAFT' | 'APPROVED' | 'SENT' | 'DISCARDED';

export interface GroundingCitation {
  source: 'CRM' | 'ACTIVITY' | 'MEETING_BRIEF' | 'KNOWLEDGE' | 'TEMPLATE';
  entityType: string;
  entityId?: string;
  field: string;
  value: string;
  fact: string;
}

export interface OutreachGenerationRequest {
  targetEntityType: 'CUSTOMER' | 'DEAL' | 'CONTACT' | 'LEAD';
  targetEntityId: string;
  channel: OutreachChannel;
  tone?: OutreachTone;
  objective?: string;
  templateId?: string;
  customPromptInstructions?: string;
}

export interface OutreachGenerationOutput {
  subject?: string;
  body: string;
  tone?: OutreachTone;
  callToAction?: string;
  groundingCitations: GroundingCitation[];
}

export interface OutreachDraftResponse {
  id: string;
  organizationId: string;
  targetEntityType: string;
  targetEntityId: string;
  channel: OutreachChannel;
  subject?: string | null;
  body: string;
  tone?: string | null;
  callToAction?: string | null;
  groundingMetadata: GroundingCitation[];
  templateId?: string | null;
  modelMetadata?: Record<string, any> | null;
  status: OutreachDraftStatus;
  createdByUserId?: string | null;
  approvedByUserId?: string | null;
  approvedAt?: Date | null;
  sentAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface GroundedContextSnapshot {
  entity: Record<string, any>;
  recentActivities: Array<{
    id: string;
    channel: string;
    activityType: string;
    subject?: string | null;
    content?: string | null;
    occurredAt: Date;
  }>;
  meetingInsights: Array<{
    title?: string;
    summary?: string;
    actionItems?: string[];
    risks?: string[];
    commitments?: string[];
  }>;
  approvedKnowledge: Array<{
    id: string;
    title: string;
    content: string;
    category?: string;
  }>;
  template?: {
    id: string;
    name: string;
    content: string;
    subject?: string;
  };
}
