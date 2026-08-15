import { getCachedPermissions } from "./permissionCache.service";

const SIDEBAR_ITEMS = [
  {
    key: "dashboard",
    label: "Dashboard",
    icon: "layout-dashboard",
    route: "/dashboard",
    permission: "dashboard.view",
  },
  {
    key: "crm",
    label: "CRM",
    icon: "users",
    route: "/crm",
    permission: "crm.view",
  },
  {
    key: "projects",
    label: "Projects",
    icon: "folder-kanban",
    route: "/projects",
    permission: "projects.view",
  },
  {
    key: "tasks",
    label: "Tasks",
    icon: "check-square",
    route: "/tasks",
    permission: "tasks.view",
  },
  {
    key: "documents",
    label: "Documents",
    icon: "file-text",
    route: "/documents",
    permission: "documents.view",
  },
  {
    key: "knowledge",
    label: "Knowledge Base",
    icon: "book-open",
    route: "/knowledge-base",
    permission: "knowledge.view",
  },
  {
    key: "employees",
    label: "Employees",
    icon: "users-round",
    route: "/hr/employees",
    permission: "employees.view",
  },
  {
    key: "attendance",
    label: "Attendance",
    icon: "calendar-check",
    route: "/hr/attendance",
    permission: "attendance.view",
  },
  {
    key: "leaves",
    label: "Leaves",
    icon: "calendar-x",
    route: "/hr/leaves",
    permission: "leaves.view",
  },
  {
    key: "finance",
    label: "Finance",
    icon: "wallet",
    route: "/finance",
    permission: "finance.view",
  },
  {
    key: "reports",
    label: "Reports",
    icon: "bar-chart-3",
    route: "/reports",
    permission: "reports.view",
  },
  {
    key: "analytics",
    label: "Analytics",
    icon: "line-chart",
    route: "/analytics",
    permission: "analytics.view",
  },
  {
    key: "marketing",
    label: "Marketing",
    icon: "megaphone",
    route: "/marketing",
    permission: "marketing.view",
  },
  {
    key: "automation",
    label: "Automation",
    icon: "bot",
    route: "/automation",
    permission: "automation.view",
  },
  {
    key: "settings",
    label: "Settings",
    icon: "settings",
    route: "/settings",
    permission: "settings.view",
  },
];

export async function getSidebarItems(
  userId: string,
  organizationId: string
) {
  const permissions =
    await getCachedPermissions(userId, organizationId);

  return SIDEBAR_ITEMS.filter(
    (item) =>
      permissions.includes(item.permission)
  );
}
