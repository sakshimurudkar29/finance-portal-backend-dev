const mockPrisma = {
  webhookEvent: {
    findUnique: jest.fn().mockResolvedValue(null),
    upsert: jest.fn().mockResolvedValue({ id: "we_1", status: "COMPLETED" }),
  },
  lead: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  leadTag: {
    createMany: jest.fn().mockResolvedValue({ count: 0 }),
  },
  leadNote: {
    create: jest.fn().mockResolvedValue({ id: "note_1" }),
  },
  leadStatusHistory: {
    create: jest.fn().mockResolvedValue({ id: "lsh_1" }),
  },
  leadActivity: {
    create: jest.fn().mockResolvedValue({ id: "act_1", createdAt: new Date(), type: "CREATED", message: "msg" }),
  },
  leadSignal: {
    findUnique: jest.fn().mockResolvedValue(null),
    create: jest.fn(),
  },
  leadSignalEvent: {
    upsert: jest.fn().mockResolvedValue({ id: "lse_1" }),
  },
  customer: {
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
  },
  contact: {
    findFirst: jest.fn().mockResolvedValue(null),
  },
  $transaction: jest.fn(async (cb: (tx: any) => Promise<any>) => cb(mockPrisma)),
};

jest.mock("../../src/lib/prisma", () => ({
  prisma: mockPrisma,
}));

jest.mock("../../src/services/assignmentEngine.service", () => ({
  assignLeadByRule: jest.fn().mockResolvedValue({ assigned: false }),
}));

jest.mock("../../src/services/automation.service", () => ({
  runAutomation: jest.fn().mockResolvedValue(undefined),
}));

import { leadIngestionService } from "../../src/services/lead/leadIngestion.service";
import { FormLeadPayloadExample } from "../../src/contracts/examples/leadIngestionExamples";

describe("Lead Ingestion - Multi-Tenant Isolation Suite", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("should enforce organizationId and reject requests without tenant context", async () => {
    await expect(
      leadIngestionService.ingestLead({
        organizationId: "",
        channel: "FORMS",
        payload: FormLeadPayloadExample,
      })
    ).rejects.toThrow(/Organization ID is required/);
  });

  it("should create separate leads for separate tenants with identical lead email", async () => {
    const orgA = "org_alpha";
    const orgB = "org_beta";

    const leadA = {
      id: "lead_org_a",
      organizationId: orgA,
      name: "Alexander Hamilton",
      email: "alexander.hamilton@treasury-corp.com",
      phone: "+12125550199",
      status: "NEW",
      source: "WEBSITE_FORM",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const leadB = {
      id: "lead_org_b",
      organizationId: orgB,
      name: "Alexander Hamilton",
      email: "alexander.hamilton@treasury-corp.com",
      phone: "+12125550199",
      status: "NEW",
      source: "WEBSITE_FORM",
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // Mock findFirst implementation
    mockPrisma.lead.findFirst.mockImplementation(async ({ where }: any) => {
      if (where?.id === "lead_org_a") return leadA;
      if (where?.id === "lead_org_b") return leadB;
      return null;
    });
    mockPrisma.lead.create.mockResolvedValueOnce(leadA);
    mockPrisma.lead.findUnique.mockResolvedValueOnce(leadA);

    const resultA = await leadIngestionService.ingestLead({
      organizationId: orgA,
      channel: "FORMS",
      payload: FormLeadPayloadExample,
    });

    expect(resultA.organizationId).toBe(orgA);
    expect(resultA.leadId).toBe("lead_org_a");
    expect(mockPrisma.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: orgA,
        }),
      })
    );

    // For Org B
    mockPrisma.lead.create.mockResolvedValueOnce(leadB);
    mockPrisma.lead.findUnique.mockResolvedValueOnce(leadB);

    const resultB = await leadIngestionService.ingestLead({
      organizationId: orgB,
      channel: "FORMS",
      payload: FormLeadPayloadExample,
    });

    expect(resultB.organizationId).toBe(orgB);
    expect(resultB.leadId).toBe("lead_org_b");
    expect(mockPrisma.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: orgB,
        }),
      })
    );

    // Confirm that findFirst dedupe lookup always passed the specific tenant's organizationId
    const findFirstCalls = mockPrisma.lead.findFirst.mock.calls;
    expect(findFirstCalls.some((call: any) => call[0]?.where?.organizationId === orgA)).toBe(true);
    expect(findFirstCalls.some((call: any) => call[0]?.where?.organizationId === orgB)).toBe(true);
    expect(findFirstCalls.every((call: any) => call[0]?.where?.organizationId === orgA || call[0]?.where?.organizationId === orgB)).toBe(true);
  });
});
