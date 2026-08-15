import { getCachedPermissions } from "./permissionCache.service";

const DASHBOARDS = [
  {
    key: "ceo",
    route: "/dashboard/ceo",
    permission: "dashboard.view",
  },
  {
    key: "cfo",
    route: "/dashboard/cfo",
    permission: "dashboard.view",
  },
  {
    key: "sales",
    route: "/dashboard/sales",
    permission: "dashboard.view",
  },
  {
    key: "operations",
    route: "/dashboard/operations",
    permission: "dashboard.view",
  },
];

export async function getDashboardPermissions(
  userId: string,
  organizationId: string
) {
  const permissions =
    await getCachedPermissions(userId, organizationId);

  return DASHBOARDS.map(
    (dashboard) => ({
      key: dashboard.key,
      route: dashboard.route,
      visible: permissions.includes(dashboard.permission),
    })
  );
}

export async function getVisibleDashboards(
  userId: string,
  organizationId: string
) {
  const dashboards =
    await getDashboardPermissions(
      userId,
      organizationId
    );

  return dashboards.filter(
    (dashboard) =>
      dashboard.visible
  );
}
