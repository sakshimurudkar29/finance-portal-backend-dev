import {
  getDashboardPermissions,
  getVisibleDashboards,
} from "./dashboardPermission.service";
import {
  getSidebarItems,
} from "./sidebar.service";
import {
  getModules,
} from "./rbac.service";
import { getUserPermissions } from "./requirePermission.service";

export async function getFrontendPermissions(
  userId: string,
  organizationId: string
) {
  const [
    sidebar,
    dashboards,
    modules,
    permissions,
  ] =
    await Promise.all([
      getSidebarItems(
        userId,
        organizationId
      ),
      getVisibleDashboards(
        userId,
        organizationId
      ),
      getModules(
        userId,
        organizationId
      ),
      getUserPermissions(
        userId,
        organizationId
      ),
    ]);

  return {
    sidebar,
    dashboards,
    modules,
    permissions,
  };
}

export async function getFrontendSidebar(
  userId: string,
  organizationId: string
) {
  return getSidebarItems(
    userId,
    organizationId
  );
}

export async function getFrontendDashboards(
  userId: string,
  organizationId: string
) {
  return getDashboardPermissions(
    userId,
    organizationId
  );
}
