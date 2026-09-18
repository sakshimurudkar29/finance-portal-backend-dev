export type RiskSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface DetectorResult {
  detected: boolean;
  riskType: string;
  severity: RiskSeverity;
  reason: string;
  evidence: Record<string, any>;
  evidenceTimestamp: Date;
  detector: string;
  detectorVersion: string;
}

export interface DealDataForAnalysis {
  id: string;
  organizationId: string;
  name: string;
  stage: string;
  amount: number;
  currency: string;
  closeDate: Date | null;
  updatedAt: Date;
  createdAt: Date;
  contact?: {
    id: string;
    name: string;
    position?: string | null;
    email?: string | null;
    notes?: string | null;
  } | null;
  activities: Array<{
    id: string;
    type: string;
    message: string;
    createdAt: Date;
  }>;
  dealNotes: Array<{
    id: string;
    note: string;
    createdAt: Date;
  }>;
  meetings?: Array<{
    id: string;
    title?: string;
    startTime?: Date;
    endTime?: Date;
  }>;
  emails?: Array<{
    id: string;
    subject?: string | null;
    createdAt: Date;
  }>;
  Task?: Array<{
    id: string;
    title: string;
    description?: string | null;
    status: string;
    dueDate?: Date | null;
    priority?: string;
  }>;
  invoices?: Array<{
    id: string;
    status: string;
    dueDate?: Date | null;
    items?: Array<{
      price: number;
      quantity: number;
    }>;
  }>;
}

export interface DetectorConfig {
  isEnabled: boolean;
  severity?: RiskSeverity;
  parameters?: Record<string, any>;
}

