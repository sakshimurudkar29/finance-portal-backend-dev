import {
  PermissionAction,
  PermissionModule,
  PrismaClient,
} from "@prisma/client";
import { PERMISSIONS } from "../../shared/constants/permissions";
import { DEFAULT_ROLE_PERMISSIONS } from "../../shared/constants/defaultRolePermissions";

const prisma = new PrismaClient();

const MODULE_MAP: Record<string, PermissionModule> = {
  dashboard: PermissionModule.DASHBOARD,
  crm: PermissionModule.CRM,
  leads: PermissionModule.LEADS,
  contacts: PermissionModule.CONTACTS,
  companies: PermissionModule.COMPANIES,
  deals: PermissionModule.DEALS,
  tasks: PermissionModule.TASKS,
  projects: PermissionModule.PROJECTS,
  documents: PermissionModule.DOCUMENTS,
  knowledge: PermissionModule.KNOWLEDGE_BASE,
  hr: PermissionModule.HR,
  employees: PermissionModule.EMPLOYEES,
  attendance: PermissionModule.ATTENDANCE,
  leaves: PermissionModule.LEAVES,
  payslips: PermissionModule.PAYSLIPS,
  shifts: PermissionModule.SHIFTS,
  finance: PermissionModule.FINANCE,
  invoices: PermissionModule.INVOICES,
  expenses: PermissionModule.EXPENSES,
  reports: PermissionModule.REPORTS,
  analytics: PermissionModule.ANALYTICS,
  marketing: PermissionModule.MARKETING,
  campaigns: PermissionModule.CAMPAIGNS,
  automation: PermissionModule.AUTOMATION,
  settings: PermissionModule.SETTINGS,
  users: PermissionModule.USERS,
  audit: PermissionModule.AUDIT,
  roles: PermissionModule.ROLES,
  notifications: PermissionModule.NOTIFICATIONS,
  email: PermissionModule.EMAIL,
  whatsapp: PermissionModule.WHATSAPP,
  calls: PermissionModule.CALLS,
  meetings: PermissionModule.MEETINGS,
  messages: PermissionModule.MESSAGES,
  communication: PermissionModule.COMMUNICATION,
  ai_copilot: PermissionModule.AI_COPILOT,
  customers: PermissionModule.CUSTOMERS,
  integrations: PermissionModule.INTEGRATIONS,
};

const ACTION_MAP: Record<string, PermissionAction> = {
  view: PermissionAction.VIEW,
  create: PermissionAction.CREATE,
  update: PermissionAction.UPDATE,
  delete: PermissionAction.DELETE,
  assign: PermissionAction.ASSIGN,
  export: PermissionAction.EXPORT,
  import: PermissionAction.IMPORT,
  approve: PermissionAction.APPROVE,
  manage: PermissionAction.MANAGE,
  access: PermissionAction.ACCESS,
  initiate: PermissionAction.INITIATE,
  send: PermissionAction.SEND,
};

function getModule(permission: string): PermissionModule {
  const module = permission.split(".")[0];

  if (!MODULE_MAP[module]) {
    throw new Error(`Unknown permission module: ${module}`);
  }

  return MODULE_MAP[module];
}

function getAction(permission: string): PermissionAction {
  const action = permission.split(".")[1];

  if (!ACTION_MAP[action]) {
    throw new Error(`Unknown permission action: ${action}`);
  }

  return ACTION_MAP[action];
}

function getName(permission: string) {
  return permission
    .split(".")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export async function seedPermissions() {
  const permissionMap = new Map<string, string>();

  for (const permission of Object.values(PERMISSIONS)) {
    const createdPermission = await prisma.permission.upsert({
      where: {
        key: permission,
      },
      update: {},
      create: {
        key: permission,
        name: getName(permission),
        module: getModule(permission),
        action: getAction(permission),
      },
    });

    permissionMap.set(permission, createdPermission.id);
  }

  for (const [roleName, permissions] of Object.entries(
    DEFAULT_ROLE_PERMISSIONS
  )) {
    const role = await prisma.role.findUnique({
      where: {
        name: roleName,
      },
    });

    if (!role) {
      continue;
    }

    for (const permission of permissions) {
      const permissionId = permissionMap.get(permission);

      if (!permissionId) {
        continue;
      }

      await prisma.rolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: role.id,
            permissionId,
          },
        },
        update: {},
        create: {
          roleId: role.id,
          permissionId,
        },
      });
    }
  }
}