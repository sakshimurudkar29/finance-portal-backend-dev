import { getDashboardPermissions, getVisibleDashboards } from "../services/rbac/dashboardPermission.service";
import * as permCache from "../services/rbac/permissionCache.service";
import { prisma } from "../lib/prisma";

jest.mock("../services/rbac/permissionCache.service");
jest.mock("../lib/prisma", () => ({
  prisma: {
    organizationMembership: {
      findFirst: jest.fn(),
    },
    user: {
      findUnique: jest.fn(),
    },
  },
}));

describe("Dashboard Permission Service RBAC Tests", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (permCache.getCachedPermissions as jest.Mock).mockResolvedValue(["dashboard.view"]);
  });

  const setupRole = (roleName: string) => {
    (prisma.organizationMembership.findFirst as jest.Mock).mockResolvedValue({
      role: { name: roleName },
    });
  };

  it("USER: should NOT see any role dashboards", async () => {
    setupRole("USER");
    const perms = await getDashboardPermissions("u-1", "org-1");
    expect(perms.every((d) => d.visible === false)).toBe(true);

    const visible = await getVisibleDashboards("u-1", "org-1");
    expect(visible).toEqual([]);
  });

  it("ADMIN: should see all 4 role dashboards", async () => {
    setupRole("ADMIN");
    const visible = await getVisibleDashboards("u-admin", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["ceo", "cfo", "sales", "operations"]);
  });

  it("CEO: should only see CEO dashboard", async () => {
    setupRole("CEO");
    const visible = await getVisibleDashboards("u-ceo", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["ceo"]);
  });

  it("CFO: should only see CFO dashboard", async () => {
    setupRole("CFO");
    const visible = await getVisibleDashboards("u-cfo", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["cfo"]);
  });

  it("SALES_HEAD: should only see Sales dashboard", async () => {
    setupRole("SALES_HEAD");
    const visible = await getVisibleDashboards("u-sales-head", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["sales"]);
  });

  it("SALES_USER: should only see Sales dashboard", async () => {
    setupRole("SALES_USER");
    const visible = await getVisibleDashboards("u-sales-user", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["sales"]);
  });

  it("OPERATIONS_HEAD: should only see Operations dashboard", async () => {
    setupRole("OPERATIONS_HEAD");
    const visible = await getVisibleDashboards("u-ops-head", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["operations"]);
  });

  it("OPS: should only see Operations dashboard", async () => {
    setupRole("OPS");
    const visible = await getVisibleDashboards("u-ops", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["operations"]);
  });

  it("OPERATIONS: should only see Operations dashboard", async () => {
    setupRole("OPERATIONS");
    const visible = await getVisibleDashboards("u-operations", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["operations"]);
  });

  it("User with matching role but missing dashboard.view permission should see nothing", async () => {
    setupRole("ADMIN");
    (permCache.getCachedPermissions as jest.Mock).mockResolvedValue([]);
    const visible = await getVisibleDashboards("u-admin-noperm", "org-1");
    expect(visible).toEqual([]);
  });

  it("User found via fallback prisma.user query should work correctly", async () => {
    (prisma.organizationMembership.findFirst as jest.Mock).mockResolvedValue(null);
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({
      role: { name: "CEO" },
    });

    const visible = await getVisibleDashboards("u-ceo-fallback", "org-1");
    expect(visible.map((d) => d.key)).toEqual(["ceo"]);
  });
});
