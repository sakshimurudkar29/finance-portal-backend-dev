import { TaskPriority } from "@prisma/client";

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
