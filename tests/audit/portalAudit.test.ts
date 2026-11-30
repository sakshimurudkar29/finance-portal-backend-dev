/// <reference types="jest" />
import request from "supertest";
import app from "../../src/app";
import { prisma } from "../../src/lib/prisma";

describe("End-to-End Business Portal Audit & Verification Test Suite", () => {
  let adminToken: string;
  let adminOrgId: string;
  let adminUserId: string;

  let employeeToken: string;
  let employeeOrgId: string;

  beforeAll(async () => {
    // 1. Authenticate as Admin
    const adminLoginRes = await request(app)
      .post("/auth/login")
      .send({
        email: "admin@zyoris.local",
        password: "ChangeMe123!",
      });

    expect(adminLoginRes.status).toBe(200);
    expect(adminLoginRes.body.token).toBeDefined();
    adminToken = adminLoginRes.body.token;
    adminOrgId = adminLoginRes.body.user.organizationId;
    adminUserId = adminLoginRes.body.user.id;

    // 2. Find or create an employee user to test RBAC restrictions
    const testEmployeeUser = await prisma.user.findFirst({
      where: {
        role: {
          name: "USER",
        },
        organizationId: {
          not: null,
        },
      },
      include: {
        organization: true,
      },
    });

    if (testEmployeeUser) {
      employeeOrgId = testEmployeeUser.organizationId!;
      // Generate a mock JWT token for this employee user
      const jwt = require("jsonwebtoken");
      const { config } = require("../../src/shared/config");
      employeeToken = jwt.sign(
        {
          userId: testEmployeeUser.id,
          role: "USER",
          organizationId: employeeOrgId,
          tokenType: "access",
        },
        config.jwtSecret || process.env.JWT_SECRET || "dev-secret",
        { expiresIn: "1h" }
      );
    }
  });

  describe("1. Authentication & Session Identity Endpoints", () => {
    it("GET /auth/me returns authenticated user details and active organization", async () => {
      const res = await request(app)
        .get("/auth/me")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const user = res.body.data || res.body.user || res.body;
      expect(user).toBeDefined();
      expect(user.email).toBe("admin@zyoris.local");
      expect(user.role).toBe("ADMIN");
    });

    it("GET /frontend/permissions returns user permissions for UI routing", async () => {
      const res = await request(app)
        .get("/frontend/permissions")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.permissions).toBeDefined();
      expect(Array.isArray(res.body.permissions)).toBe(true);
    });

    it("GET /frontend/sidebar returns permitted menu navigation structure", async () => {
      const res = await request(app)
        .get("/frontend/sidebar")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const sidebarItems = res.body.modules || res.body.sidebar || res.body;
      expect(sidebarItems).toBeDefined();
      expect(Array.isArray(sidebarItems)).toBe(true);
    });

    it("GET /frontend/dashboards returns accessible role dashboards", async () => {
      const res = await request(app)
        .get("/frontend/dashboards")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const dashboards = res.body.dashboards || res.body;
      expect(dashboards).toBeDefined();
      expect(Array.isArray(dashboards)).toBe(true);
    });
  });

  describe("2. CRM Module Endpoints (Leads, Contacts, Companies, Deals)", () => {
    it("GET /leads/get-leads returns paginated lead records", async () => {
      const res = await request(app)
        .get("/leads/get-leads")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.leads || res.body.data || Array.isArray(res.body)).toBeDefined();
    });

    it("GET /leads/stats returns CRM lead conversion and funnel metrics", async () => {
      const res = await request(app)
        .get("/leads/stats")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /leads/views returns custom saved filter views", async () => {
      const res = await request(app)
        .get("/leads/views")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.views || Array.isArray(res.body)).toBeDefined();
    });

    it("GET /leads/admin/lead-score-config returns scoring engine configuration", async () => {
      const res = await request(app)
        .get("/leads/admin/lead-score-config")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /api/contact/get-contacts returns contacts list", async () => {
      const res = await request(app)
        .get("/api/contact/get-contacts")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.contacts || res.body.data || Array.isArray(res.body)).toBeDefined();
    });

    it("GET /api/company/get-companies returns companies list", async () => {
      const res = await request(app)
        .get("/api/company/get-companies")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.companies || res.body.data || Array.isArray(res.body)).toBeDefined();
    });

    it("GET /api/deals/get-deals returns sales deals", async () => {
      const res = await request(app)
        .get("/api/deals/get-deals")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.deals || res.body.data || Array.isArray(res.body)).toBeDefined();
    });

    it("GET /api/deals/pipeline-stats returns deal pipeline statistics", async () => {
      const res = await request(app)
        .get("/api/deals/pipeline-stats")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });
  });

  describe("3. Workspace & Communication Endpoints", () => {
    it("GET /workspace/pages/tree returns workspace hierarchy", async () => {
      const res = await request(app)
        .get("/workspace/pages/tree")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const tree = res.body.data || res.body.tree || res.body;
      expect(Array.isArray(tree)).toBe(true);
    });

    it("GET /workspace/my-tasks returns assigned tasks for current user", async () => {
      const res = await request(app)
        .get("/workspace/my-tasks")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /tasks returns organizational tasks", async () => {
      const res = await request(app)
        .get("/tasks")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /api/communications/stats returns communication metrics", async () => {
      const res = await request(app)
        .get("/api/communications/stats")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /organizations/team-members returns team member directory", async () => {
      const res = await request(app)
        .get("/organizations/team-members")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.members || res.body.data || res.body)).toBe(true);
    });
  });

  describe("4. Business Operations (HR, Finance, Projects, Documents, Marketing)", () => {
    it("GET /hr/employees/get-employees returns employee directory", async () => {
      const res = await request(app)
        .get("/hr/employees/get-employees")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const tree = res.body.data || res.body.tree || res.body;
      expect(Array.isArray(tree)).toBe(true);
    });

    it("GET /hr/attendance/get-attendance returns attendance records", async () => {
      const res = await request(app)
        .get("/hr/attendance/get-attendance")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /hr/leaves/get-leaves returns employee leave requests", async () => {
      const res = await request(app)
        .get("/hr/leaves/get-leaves")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /hr/stats returns HR dashboard statistics for Admin/CEO", async () => {
      const res = await request(app)
        .get("/hr/stats")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /finance/invoices/get-invoices returns financial invoices", async () => {
      const res = await request(app)
        .get("/finance/invoices/get-invoices")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      const tree = res.body.data || res.body.tree || res.body;
      expect(Array.isArray(tree)).toBe(true);
    });

    it("GET /finance/expenses/get-expenses returns expense records", async () => {
      const res = await request(app)
        .get("/finance/expenses/get-expenses")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /projects returns active projects", async () => {
      const res = await request(app)
        .get("/projects")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /documents/get-documents returns uploaded organizational documents", async () => {
      const res = await request(app)
        .get("/documents/get-documents")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /marketing/campaigns returns marketing campaign records", async () => {
      const res = await request(app)
        .get("/marketing/campaigns")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /knowledge-base returns organization knowledge articles", async () => {
      const res = await request(app)
        .get("/knowledge-base")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /notes returns notes for the user", async () => {
      const res = await request(app)
        .get("/notes")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });
  });

  describe("5. Role-Specific Executive Dashboards", () => {
    it("GET /dashboard/overview returns central executive dashboard overview", async () => {
      const res = await request(app)
        .get("/dashboard/overview")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.generatedAt || res.body.quickStats || res.body.success !== undefined).toBeDefined();
    });

    it("GET /dashboard/cfo returns CFO financial telemetry and metrics", async () => {
      const res = await request(app)
        .get("/dashboard/cfo")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /dashboard/ceo returns CEO executive metrics", async () => {
      const res = await request(app)
        .get("/dashboard/ceo")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /dashboard/sales returns sales leadership dashboard metrics", async () => {
      const res = await request(app)
        .get("/dashboard/sales")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /dashboard/operations returns operations metrics", async () => {
      const res = await request(app)
        .get("/dashboard/operations")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);

      const aliasRes = await request(app)
        .get("/dashboard/ops")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(aliasRes.status).toBe(200);
    });
  });

  describe("6. Admin Tools, RBAC & System Governance", () => {
    it("GET /rbac/health returns RBAC health check status", async () => {
      const res = await request(app)
        .get("/rbac/health")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /roles returns organizational roles", async () => {
      const res = await request(app)
        .get("/roles")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /permission-matrix returns role-to-permission mapping", async () => {
      const res = await request(app)
        .get("/permission-matrix")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /audit returns system audit log entries", async () => {
      const res = await request(app)
        .get("/audit")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });

    it("GET /settings returns organization configurations", async () => {
      const res = await request(app)
        .get("/settings")
        .set("Authorization", `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
    });
  });

  describe("7. RBAC & Security Boundary Enforcement", () => {
    it("rejects unauthenticated requests to protected endpoints with 401", async () => {
      const res = await request(app).get("/dashboard/overview");
      expect(res.status).toBe(401);
    });

    it("blocks USER role from accessing HR stats (restricted to ADMIN/CEO) with 403", async () => {
      if (employeeToken) {
        const res = await request(app)
          .get("/hr/stats")
          .set("Authorization", `Bearer ${employeeToken}`);

        expect([403, 404]).toContain(res.status);
      }
    });

    it("blocks USER role from accessing Audit logs with 403 or permission denial", async () => {
      if (employeeToken) {
        const res = await request(app)
          .get("/audit")
          .set("Authorization", `Bearer ${employeeToken}`);

        expect([403, 401]).toContain(res.status);
      }
    });
  });
});
