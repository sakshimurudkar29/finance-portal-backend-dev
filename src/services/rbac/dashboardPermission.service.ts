import { prisma } from "../../lib/prisma";
import { getCachedPermissions } from "./permissionCache.service";

const DASHBOARDS = [
  {
    key: "ceo",
    route: "/dashboard/ceo",
    permission: "dashboard.view",
    roles: ["ADMIN", "CEO"],
  },
  {
    key: "cfo",
    route: "/dashboard/cfo",
    permission: "dashboard.view",
    roles: ["ADMIN", "CFO"],
  },
  {
    key: "sales",
    route: "/dashboard/sales",
    permission: "dashboard.view",
    roles: ["ADMIN", "SALES_HEAD", "SALES_USER"],
  },
  {
    key: "operations",
    route: "/dashboard/operations",
    permission: "dashboard.view",
    roles: ["ADMIN", "OPERATIONS_HEAD", "OPS", "OPERATIONS"],
  },
];

async function getUserRole(
  userId: string,
  organizationId: string
): Promise<string | null> {
  if (organizationId) {
    const membership = await prisma.organizationMembership.findFirst({
      where: {
        userId,
        organizationId,
        isActive: true,
      },
      include: {
        role: true,
      },
    });

    if (membership?.role?.name) {
      return membership.role.name;
    }
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { role: true },
  });

  return user?.role?.name ?? null;
}

export async function getDashboardPermissions(
  userId: string,
  organizationId: string
) {
  const permissions =
    await getCachedPermissions(userId, organizationId);
  const userRole = await getUserRole(userId, organizationId);
  const normalizedRole = (userRole || "").trim().toUpperCase();

  return DASHBOARDS.map(
    (dashboard) => ({
      key: dashboard.key,
      route: dashboard.route,
      visible:
        permissions.includes(dashboard.permission) &&
        dashboard.roles.includes(normalizedRole),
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
