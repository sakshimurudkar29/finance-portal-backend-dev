import {
  getFallbackBriefing,
  getFallbackAnomalies,
  MorningBriefingSchema,
  AnomalyListSchema,
} from "../services/ai/validators/dashboardValidators";
import {
  generateRecommendations,
  RecommendationInput,
} from "../services/recommendationService";

describe("RBAC AI Personalization & Fallbacks Unit Tests", () => {
  describe("dashboardValidators role-specific fallback generation", () => {
    const roles = [
      "CEO",
      "CFO",
      "HR",
      "HR_MANAGER",
      "SALES_HEAD",
      "OPERATIONS_HEAD",
      "MARKETING_MANAGER",
      "SUPPORT_EXECUTIVE",
      "GENERAL",
    ];

    test.each(roles)("should generate valid Zod-compliant briefing fallback for role %s", (role) => {
      const fallback = getFallbackBriefing("Test User", role);
      const validation = MorningBriefingSchema.safeParse(fallback);
      expect(validation.success).toBe(true);
      expect(fallback.summaryBullets.length).toBeGreaterThan(0);
      expect(fallback.greeting).toBeTruthy();

      if (role === "HR" || role === "HR_MANAGER") {
        expect(
          fallback.summaryBullets.some((b: string) => b.toLowerCase().includes("attendance") || b.toLowerCase().includes("leave"))
        ).toBe(true);
      } else if (role === "CFO") {
        expect(
          fallback.summaryBullets.some((b: string) => b.toLowerCase().includes("revenue") || b.toLowerCase().includes("invoice"))
        ).toBe(true);
      } else if (role === "OPERATIONS_HEAD") {
        expect(
          fallback.summaryBullets.some((b: string) => b.toLowerCase().includes("task") || b.toLowerCase().includes("inventory"))
        ).toBe(true);
      } else if (role === "MARKETING_MANAGER") {
        expect(
          fallback.summaryBullets.some((b: string) => b.toLowerCase().includes("campaign") || b.toLowerCase().includes("spend"))
        ).toBe(true);
      }
    });

    test.each(roles)("should generate valid Zod-compliant anomalies fallback for role %s", (role) => {
      const fallback = getFallbackAnomalies(role);
      const validation = AnomalyListSchema.safeParse(fallback);
      expect(validation.success).toBe(true);
      expect(fallback.anomalies.length).toBeGreaterThan(0);

      if (role === "HR") {
        expect(fallback.anomalies[0].title).toContain("Attendance");
      } else if (role === "CFO") {
        expect(fallback.anomalies[0].title).toContain("Invoice");
      } else if (role === "OPERATIONS_HEAD") {
        expect(fallback.anomalies[0].title).toContain("Bottleneck");
      } else if (role === "MARKETING_MANAGER") {
        expect(fallback.anomalies[0].title).toContain("Lead Acquisition");
      }
    });
  });

  describe("recommendationService role-tailored strategic recommendations", () => {
    const baseInput: RecommendationInput = {
      revenue: [],
      deals: [],
      marketing: [],
      expenses: [],
      inventory: [],
      leaves: [
        {
          id: "l1",
          employeeId: "e1",
          leaveType: "ANNUAL",
          startDate: new Date(),
          endDate: new Date(),
          status: "PENDING",
          reason: "Vacation",
          approvedBy: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        } as any,
      ],
      tasks: [
        {
          id: "t1",
          title: "Setup infra",
          description: null,
          status: "TODO",
          priority: "HIGH",
          dueDate: new Date(Date.now() - 86400000),
          createdAt: new Date(),
          updatedAt: new Date(),
          organizationId: "org1",
          assigneeId: null,
          creatorId: null,
          projectId: null,
          dealId: null,
        } as any,
      ],
    };

    test("should return HR leave and attendance recommendations for HR role", () => {
      const recs = generateRecommendations({ ...baseInput, role: "HR_MANAGER" });
      expect(recs.some((r) => r.type === "HR_LEAVE_BACKLOG")).toBe(true);
      expect(recs.some((r) => r.type === "ATTENDANCE_OPTIMIZATION")).toBe(true);
    });

    test("should return CFO financial and cash recovery recommendations for CFO role", () => {
      const recs = generateRecommendations({ ...baseInput, role: "CFO" });
      expect(recs.some((r) => r.type === "CASH_RECOVERY")).toBe(true);
      expect(recs.some((r) => r.type === "EXPENSE_AUDIT")).toBe(true);
    });

    test("should return Operations task bottleneck and inventory recommendations for OPERATIONS_HEAD", () => {
      const recs = generateRecommendations({ ...baseInput, role: "OPERATIONS_HEAD" });
      expect(recs.some((r) => r.type === "TASK_BOTTLENECK_RESOLUTION")).toBe(true);
      expect(recs.some((r) => r.type === "INVENTORY_REBALANCE")).toBe(true);
    });

    test("should return Marketing budget reallocation recommendations for MARKETING_MANAGER", () => {
      const recs = generateRecommendations({ ...baseInput, role: "MARKETING_MANAGER" });
      expect(recs.some((r) => r.type === "REALLOCATE_MARKETING")).toBe(true);
      expect(recs.some((r) => r.type === "CAMPAIGN_SCALE")).toBe(true);
    });
  });
});
