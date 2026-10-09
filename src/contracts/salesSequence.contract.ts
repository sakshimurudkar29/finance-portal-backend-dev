export type SequenceStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ARCHIVED';

export type SequenceStepType = 
  | 'SEND_EMAIL' 
  | 'SEND_WHATSAPP' 
  | 'CALL_TASK' 
  | 'WAIT_DELAY' 
  | 'WAIT_CONDITION' 
  | 'BRANCH_CONDITION' 
  | 'CUSTOM_ACTION'
  | 'EMAIL'
  | 'WHATSAPP'
  | 'CALL'
  | 'TASK'
  | 'WAIT'
  | 'LINKEDIN';

export type SequenceEnrollmentStatus = 
  | 'ACTIVE' 
  | 'PAUSED' 
  | 'COMPLETED' 
  | 'TERMINATED_REPLY' 
  | 'TERMINATED_OPT_OUT' 
  | 'TERMINATED_CONVERTED' 
  | 'CANCELLED' 
  | 'FAILED';

export type SequenceExecutionStatus = 'PENDING' | 'EXECUTING' | 'COMPLETED' | 'FAILED' | 'SKIPPED';

export interface SequenceExitCriteria {
  stopOnReply: boolean;
  stopOnOptOut: boolean;
  stopOnConversion: boolean;
}

export interface SequenceCondition {
  field: string;
  operator: 'EQUALS' | 'NOT_EQUALS' | 'GREATER_THAN' | 'LESS_THAN' | 'CONTAINS';
  value: any;
  trueStepOrder?: number;
  falseStepOrder?: number;
}

export interface SequenceStepConfig {
  delayMinutes?: number;
  templateId?: string;
  channel?: string;
  subject?: string;
  body?: string;
  condition?: SequenceCondition;
  customActionType?: string;
  [key: string]: any;
}

export interface SequenceStepInput {
  stepOrder: number;
  stepType: SequenceStepType;
  name?: string;
  config: SequenceStepConfig;
}

export interface CreateSequenceDTO {
  name: string;
  description?: string;
  exitCriteria?: SequenceExitCriteria;
  steps: SequenceStepInput[];
}

export interface UpdateSequenceDTO {
  name?: string;
  description?: string;
  exitCriteria?: SequenceExitCriteria;
  steps?: SequenceStepInput[];
}

export interface EnrollTargetDTO {
  sequenceId: string;
  targetEntityType: 'CUSTOMER' | 'CONTACT' | 'LEAD';
  targetEntityId: string;
  metadata?: Record<string, any>;
}

export interface StepExecutionResult {
  stepOrder: number;
  stepType: SequenceStepType;
  status: SequenceExecutionStatus;
  output?: any;
  nextStepOrder?: number | null;
  delayMinutesUntilNext?: number;
  terminated?: boolean;
  terminationReason?: string;
}
