import { TaskPriority, TaskStatus } from "@prisma/client";

export type AssignmentScope = "ORGANIZATION" | "DEPARTMENT" | "EMPLOYEE";

export type AssigneeType = "DEPARTMENT" | "USER";

export interface AssignPageAsTaskInput {
  pageId: string;
  assigneeType: AssigneeType;
  targetDepartment?: string;
  targetUserId?: string;
  title?: string;
  description?: string;
  dueDate?: string | Date;
  priority?: TaskPriority;
  metadata?: Record<string, any>;
}

export interface ReassignTaskInput {
  taskId: string;
  assigneeType: AssigneeType;
  targetDepartment?: string;
  targetUserId?: string;
  reason?: string;
  metadata?: Record<string, any>;
}

export interface DepartmentSummary {
  name: string;
  memberCount: number;
}

export interface EmployeeScopeMember {
  userId: string;
  name: string | null;
  email: string;
  department: string;
  role: string | null;
}

export interface AssignableScopesResponse {
  organizationId: string;
  departments: DepartmentSummary[];
  employees: EmployeeScopeMember[];
}

export interface PageTaskAssignmentResult {
  taskId: string;
  pageId: string;
  pageTitle: string;
  organizationId: string;
  scope: AssignmentScope;
  assigneeType: AssigneeType;
  assignedToId: string | null;
  department: string | null;
  assignedById: string;
  status: string;
  priority: TaskPriority;
  dueDate: Date | null;
  createdAt: Date;
}

/**
 * Canonical effective assignment response exposed for frontend use.
 * Standardized schema across manual page assignment, direct reassignment,
 * bulk actions, and CSV task imports.
 */
export interface EffectiveAssignmentResponse {
  taskId: string;
  organizationId: string;
  scope: AssignmentScope;
  assigneeType: AssigneeType;
  department: string | null;
  assignedTo: {
    id: string;
    name: string | null;
    email: string;
  } | null;
  assignedBy: {
    id: string;
    name?: string | null;
  };
  assignedAt: Date | string;
  previousAssigneeId?: string | null;
  status: TaskStatus | string;
  priority: TaskPriority;
  dueDate: Date | null;
  source: string;
  pageContext?: {
    pageId: string;
    pageTitle: string;
  };
  metadata?: Record<string, any>;
}

export interface BulkAssignTasksInput {
  taskIds: string[];
  assigneeType: AssigneeType;
  targetDepartment?: string;
  targetUserId?: string;
  reason?: string;
}

export interface CsvTaskRowInput {
  title: string;
  description?: string;
  assigneeType?: AssigneeType;
  targetDepartment?: string;
  targetUserId?: string;
  dueDate?: string;
  priority?: TaskPriority;
}

export interface ImportTasksFromCsvInput {
  rows: CsvTaskRowInput[];
  defaultProjectId?: string;
}

export interface BulkTaskAssignmentResult {
  successful: EffectiveAssignmentResponse[];
  failed: {
    index?: number;
    taskId?: string;
    title?: string;
    error: string;
  }[];
  total: number;
  successCount: number;
  failureCount: number;
}
