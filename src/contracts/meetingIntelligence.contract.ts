export interface MeetingPrepRequest {
  meetingId?: string;
  dealId?: string;
  customerId?: string;
  contactId?: string;
  leadId?: string;
  meetingTitle?: string;
  scheduledStartTime?: string | Date;
  attendeeEmails?: string[];
}

export interface MeetingPrepResponse {
  meetingContext: {
    title?: string;
    scheduledStartTime?: Date;
    lead?: { id: string; name: string; company?: string | null; email?: string | null; status?: string | null } | null;
    account?: { id: string; name: string; industry?: string | null; website?: string | null } | null;
    customer?: { id: string; name: string; email?: string | null; phone?: string | null; lifecycleState?: string | null } | null;
    deal?: { id: string; name: string; stage: string; amount: number; currency: string; closeDate?: Date | null } | null;
    stakeholders: Array<{ name: string; role?: string; email?: string; phone?: string }>;
  };
  observedFacts: {
    recentActivities: Array<{ id: string; channel: string; activityType: string; subject?: string | null; occurredAt: Date }>;
    previousCommitments: Array<{ description: string; status: string; date?: string }>;
    openActionItems: Array<{ task: string; assignee?: string; dueDate?: string }>;
    knownRisks: Array<{ risk: string; severity: string }>;
  };
  derivedContext: {
    dealHealth: string;
    engagementVelocity: string;
    talkingPoints: string[];
  };
  recommendations: {
    suggestedAgenda: Array<{ topic: string; durationMins: number; rationale: string }>;
    openQuestions: string[];
  };
}

export interface TranscriptProcessRequest {
  transcript: string;
  meetingId?: string;
  activityId?: string;
  dealId?: string;
  customerId?: string;
  contactId?: string;
}

export interface TranscriptActionItem {
  task: string;
  assignee?: string | null;
  dueDate?: string | null;
  evidence?: string | null;
  confidence: number;
}

export interface TranscriptCommitment {
  description: string;
  owner?: string | null;
  status: string;
  evidence?: string | null;
  confidence: number;
}

export interface TranscriptObjection {
  objection: string;
  objectionType: string;
  response?: string | null;
  resolved: boolean;
  evidence?: string | null;
  confidence: number;
}

export interface TranscriptRequirement {
  requirement: string;
  status: "MENTIONED" | "CONFIRMED" | "BLOCKER";
  evidence?: string | null;
  confidence: number;
}

export interface TranscriptRisk {
  type: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  description: string;
  evidence?: string | null;
}

export interface TranscriptParticipant {
  name: string;
  role?: string | null;
  sentiment?: "POSITIVE" | "NEUTRAL" | "NEGATIVE" | "UNKNOWN";
}

export interface TranscriptIntelligenceResponse {
  id: string;
  meetingId?: string | null;
  activityId?: string | null;
  dealId?: string | null;
  customerId?: string | null;
  status: "PENDING" | "PROCESSING" | "COMPLETED" | "FAILED";
  summary: string | null;
  actionItems: TranscriptActionItem[];
  commitments: TranscriptCommitment[];
  objections: TranscriptObjection[];
  requirements: TranscriptRequirement[];
  importantTopics: string[];
  risks: TranscriptRisk[];
  participants: TranscriptParticipant[];
  modelMetadata?: Record<string, unknown> | null;
  errorMessage?: string | null;
  processedAt?: Date | null;
}
