import { PERMISSIONS } from "../shared/constants/permissions";

export type Permission =
  (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export type PermissionModule =
  | "DASHBOARD"
  | "CRM"
  | "LEADS"
  | "CONTACTS"
  | "COMPANIES"
  | "DEALS"
  | "TASKS"
  | "PROJECTS"
  | "DOCUMENTS"
  | "KNOWLEDGE_BASE"
  | "HR"
  | "EMPLOYEES"
  | "ATTENDANCE"
  | "LEAVES"
  | "PAYSLIPS"
  | "SHIFTS"
  | "FINANCE"
  | "INVOICES"
  | "EXPENSES"
  | "REPORTS"
  | "ANALYTICS"
  | "MARKETING"
  | "CAMPAIGNS"
  | "AUTOMATION"
  | "SETTINGS"
  | "USERS"
  | "AUDIT"
  | "ROLES"
  | "NOTIFICATIONS"
  | "EMAIL"
  | "WHATSAPP"
  | "CALLS"
  | "MEETINGS"
  | "MESSAGES"
  | "COMMUNICATION"
  | "AI_COPILOT";

export type PermissionAction =
  | "VIEW"
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "ASSIGN"
  | "EXPORT"
  | "IMPORT"
  | "APPROVE"
  | "MANAGE";