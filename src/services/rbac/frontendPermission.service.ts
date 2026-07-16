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

export async function getFrontendPermissions(
  userId: string,
  role: string
) {
  const [
    sidebar,
    dashboards,
    modules,
  ] =
    await Promise.all([
      getSidebarItems(
        userId
      ),
      getVisibleDashboards(
        userId,
        role
      ),
      getModules(
        userId
      ),
    ]);

  return {
    sidebar,
    dashboards,
    modules,
  };
}

export async function getFrontendSidebar(
  userId: string
) {
  return getSidebarItems(
    userId
  );
}

export async function getFrontendDashboards(
  userId: string,
  role: string
) {
  return getDashboardPermissions(
    userId,
    role
  );
}