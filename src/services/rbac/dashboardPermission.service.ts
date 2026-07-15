import { getPermissionMap } from "./permission.service";

const DASHBOARDS = [
  {
    key: "ceo",
    route: "/dashboard/ceo",
    permission: "dashboard.view",
    roles: ["CEO"],
  },
  {
    key: "cfo",
    route: "/dashboard/cfo",
    permission: "dashboard.view",
    roles: ["CFO"],
  },
  {
    key: "sales",
    route: "/dashboard/sales",
    permission: "dashboard.view",
    roles: ["SALES_HEAD", "SALES_EXECUTIVE"],
  },
  {
    key: "operations",
    route: "/dashboard/operations",
    permission: "dashboard.view",
    roles: ["OPERATIONS_HEAD"],
  },
];

export async function getDashboardPermissions(
  userId: string,
  role: string
) {
  const permissions =
    await getPermissionMap(userId);

  return DASHBOARDS.map(
    (dashboard) => ({
      key: dashboard.key,
      route: dashboard.route,
      visible:
        permissions[
          dashboard.permission
        ] &&
        dashboard.roles.includes(
          role
        ),
    })
  );
}

export async function getVisibleDashboards(
  userId: string,
  role: string
) {
  const dashboards =
    await getDashboardPermissions(
      userId,
      role
    );

  return dashboards.filter(
    (dashboard) =>
      dashboard.visible
  );
}