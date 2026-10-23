import { extractLeadsFromText, parseHeuristically } from "../services/import/textLeadExtraction.service";
import { importLeadsFromText } from "../services/import/textLeadImport.service";
import { prisma } from "../lib/prisma";
import { LeadStatus } from "@prisma/client";

// Mock Prisma for isolated testing
jest.mock("../lib/prisma", () => ({
  prisma: {
    lead: {
      findMany: jest.fn(),
      create: jest.fn(),
      findUnique: jest.fn(),
    },
    leadTag: {
      createMany: jest.fn(),
    },
    leadNote: {
      create: jest.fn(),
    },
    leadStatusHistory: {
      create: jest.fn(),
    },
    leadActivity: {
      create: jest.fn(),
    },
    $transaction: jest.fn((cb) => (typeof cb === "function" ? cb(prisma) : Promise.all(cb))),
  },
}));

describe("Text Lead Extraction & Import Engine", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("Heuristic & AI Text Extraction", () => {
    it("extracts a single lead from Key-Value formatted text", async () => {
      const text = `
Name: Robert Downey
Company: Stark Enterprises
Email: robert.downey@stark.com
Phone: +1 (212) 555-0199
Designation: Chief Executive Officer
City: New York
Budget: 75000
Notes: Interested in quarterly enterprise AI plan
Tags: Enterprise, High Priority
`;

      const leads = await extractLeadsFromText(text);

      expect(leads.length).toBe(1);
      expect(leads[0].name).toBe("Robert Downey");
      expect(leads[0].company).toBe("Stark Enterprises");
      expect(leads[0].email).toBe("robert.downey@stark.com");
      expect(leads[0].phone).toMatch(/\+?1?2125550199/);
      expect(leads[0].jobTitle).toBe("Chief Executive Officer");
      expect(leads[0].city).toBe("New York");
      expect(leads[0].budget).toBe(75000);
      expect(leads[0].note).toBe("Interested in quarterly enterprise AI plan");
      expect(leads[0].tags).toEqual(["Enterprise", "High Priority"]);
    });

    it("extracts multiple leads from unstructured paragraphs separated by blank lines", async () => {
      const text = `
Alice Walker
Director of Operations at Acme Corp
Email: alice@acmewidgets.com
Phone: +1 415 555 1234
City: San Francisco

Bob Martinez
CTO, Globex Logistics
bob.martinez@globex.net
Phone: (312) 555-7890
City: Chicago
Note: Needs fast onboarding by next month
`;

      const leads = await extractLeadsFromText(text);

      expect(leads.length).toBe(2);

      const alice = leads.find((l) => l.email === "alice@acmewidgets.com");
      expect(alice).toBeDefined();
      expect(alice?.name).toBe("Alice Walker");
      expect(alice?.company).toBe("Acme Corp");
      expect(alice?.jobTitle).toBe("Director of Operations");
      expect(alice?.city).toBe("San Francisco");

      const bob = leads.find((l) => l.email === "bob.martinez@globex.net");
      expect(bob).toBeDefined();
      expect(bob?.name).toBe("Bob Martinez");
      expect(bob?.company).toBe("Globex Logistics");
      expect(bob?.jobTitle).toBe("CTO");
      expect(bob?.city).toBe("Chicago");
    });

    it("extracts multiple leads from numbered or bulleted list", async () => {
      const text = `
1. Bruce Wayne | Wayne Enterprises | bruce@waynecorp.com | +1 609-555-0142 | Chairman | Gotham
2. Clark Kent | Daily Planet | clark.kent@dailyplanet.org | +1 212-555-0188 | Senior Reporter | Metropolis
3. Diana Prince | Themyscira Antiques | diana@amazon.gr | +30 210 555 0199 | Curator | Athens
`;

      const leads = await extractLeadsFromText(text);

      expect(leads.length).toBe(3);

      expect(leads[0].name).toBe("Bruce Wayne");
      expect(leads[0].company).toBe("Wayne Enterprises");
      expect(leads[0].email).toBe("bruce@waynecorp.com");
      expect(leads[0].jobTitle).toBe("Chairman");

      expect(leads[1].name).toBe("Clark Kent");
      expect(leads[1].company).toBe("Daily Planet");
      expect(leads[1].email).toBe("clark.kent@dailyplanet.org");
      expect(leads[1].jobTitle).toBe("Senior Reporter");

      expect(leads[2].name).toBe("Diana Prince");
      expect(leads[2].email).toBe("diana@amazon.gr");
    });

    it("handles missing information safely without hallucinating fake data", async () => {
      const text = `
Contact Person: Samantha Ray
Email: samantha.ray@startup.io
Phone: 9876543210
`;

      const leads = await extractLeadsFromText(text);

      expect(leads.length).toBe(1);
      expect(leads[0].name).toBe("Samantha Ray");
      expect(leads[0].email).toBe("samantha.ray@startup.io");
      expect(leads[0].company).toBeNull();
      expect(leads[0].jobTitle).toBeNull();
      expect(leads[0].city).toBeNull();
      expect(leads[0].budget).toBeNull();
    });

    it("safely handles empty or whitespace-only text", async () => {
      const leads = await extractLeadsFromText("   \n\n  \t ");
      expect(leads).toEqual([]);
    });

    it("heuristically parses diverse formats without AI", () => {
      // Test 1: Semicolon delimited
      const semi = parseHeuristically("Tony Stark; Stark Ind; tony@stark.com; 555-0101; Chief Engineer; Malibu");
      expect(semi.length).toBe(1);
      expect(semi[0].name).toBe("Tony Stark");
      expect(semi[0].company).toBe("Stark Ind");
      expect(semi[0].email).toBe("tony@stark.com");
      expect(semi[0].jobTitle).toBe("Chief Engineer");
      expect(semi[0].city).toBe("Malibu");

      // Test 2: Freeform paragraph with email and title
      const freeform = parseHeuristically("Natasha Romanoff, Head of Security at Shield Corp\nEmail: natasha@shield.gov\nPhone: +1 555-0199");
      expect(freeform.length).toBe(1);
      expect(freeform[0].name).toBe("Natasha Romanoff");
      expect(freeform[0].company).toBe("Shield Corp");
      expect(freeform[0].email).toBe("natasha@shield.gov");
      expect(freeform[0].jobTitle).toBe("Head of Security");

      // Test 3: Multiple bullet items
      const bullets = parseHeuristically(`
- Bruce Banner - Stark Labs - bruce@stark.com - Research Director
- Clint Barton - Hawkeye Ltd - clint@hawkeye.com - Archer Lead
`);
      expect(bullets.length).toBe(2);
      expect(bullets[0].name).toBe("Bruce Banner");
      expect(bullets[0].email).toBe("bruce@stark.com");
      expect(bullets[1].name).toBe("Clint Barton");
      expect(bullets[1].email).toBe("clint@hawkeye.com");
    });
  });

  describe("Validation, Deduplication, and Database Persistence", () => {
    it("persists valid leads and detects intra-batch and database duplicates", async () => {
      // Mock existing leads in DB: one already has email 'existing@crm.com'
      (prisma.lead.findMany as jest.Mock).mockResolvedValue([
        { email: "existing@crm.com", phone: "+1 555-999-0000" },
      ]);

      (prisma.lead.create as jest.Mock).mockImplementation(({ data }: any) => {
        return Promise.resolve({
          id: `lead_${Math.random().toString(36).substring(2, 9)}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      });

      (prisma.lead.findUnique as jest.Mock).mockImplementation(({ where }: any) => {
        return Promise.resolve({
          id: where.id,
          name: "Test Lead",
          tags: [],
          assignedTo: null,
        });
      });

      const text = `
Name: Fresh Lead
Company: Fresh Corp
Email: fresh@crm.com
Phone: +1 555-111-2222
Designation: Marketing Lead

Name: Existing In DB
Company: Old Corp
Email: existing@crm.com
Phone: +1 555-333-4444

Name: Duplicate In Batch
Company: Another Corp
Email: fresh@crm.com
Phone: +1 555-555-6666
`;

      const result = await importLeadsFromText({
        text,
        organizationId: "org_test",
        createdById: "user_test",
      });

      expect(result.success).toBe(true);
      expect(result.totalExtracted).toBe(3);
      expect(result.importedCount).toBe(1); // Only Fresh Lead should be saved
      expect(result.failedCount).toBe(2); // existing@crm.com and duplicate in batch fail

      // 1 valid lead saved
      expect(result.importedLeads.length).toBe(1);

      // 2 failed leads with specific duplicate reasons
      const dbDup = result.failedLeads.find((f) => f.lead.email === "existing@crm.com");
      expect(dbDup).toBeDefined();
      expect(dbDup?.reason).toContain("already exists");

      const batchDup = result.failedLeads.find((f) => f.reason.includes("batch"));
      expect(batchDup).toBeDefined();

      // Verify Prisma transactions were executed
      expect(prisma.lead.create).toHaveBeenCalledTimes(1);
      expect(prisma.leadStatusHistory.create).toHaveBeenCalledTimes(1);
      expect(prisma.leadActivity.create).toHaveBeenCalledTimes(1);
    });

    it("rejects leads with invalid email format", async () => {
      (prisma.lead.findMany as jest.Mock).mockResolvedValue([]);

      const text = `
Name: Bad Email Lead
Company: Broken LLC
Email: not-a-valid-email-address
Phone: +1 555-000-1111
`;

      const result = await importLeadsFromText({
        text,
        organizationId: "org_test",
        createdById: "user_test",
      });

      // Zod rejects invalid email format
      expect(result.importedCount).toBe(0);
      expect(result.failedCount).toBe(1);
      expect(result.failedLeads[0].reason).toContain("Invalid email");
    });

    it("verifies partial-success, exact count matching, and organization isolation", async () => {
      // org_test has 1 existing lead in DB
      (prisma.lead.findMany as jest.Mock).mockImplementation(({ where }: any) => {
        expect(where.organizationId).toBe("org_alpha");
        return Promise.resolve([
          { email: "existing@alpha.com", phone: "+1 555-999-0000" }
        ]);
      });

      let saveAttempts = 0;
      const createdLeadsStore = new Map<string, any>();
      (prisma.lead.create as jest.Mock).mockImplementation(({ data }: any) => {
        saveAttempts++;
        expect(data.organizationId).toBe("org_alpha");
        if (data.name === "Crashing DB Lead") {
          throw new Error("Simulated database disk failure on row insert");
        }
        const createdRecord = {
          id: `lead_${saveAttempts}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        createdLeadsStore.set(createdRecord.id, createdRecord);
        return Promise.resolve(createdRecord);
      });

      (prisma.lead.findUnique as jest.Mock).mockImplementation(({ where }: any) => {
        const found = createdLeadsStore.get(where.id);
        return Promise.resolve(
          found || {
            id: where.id,
            name: "Mock Lead",
            tags: [],
            assignedTo: null,
          }
        );
      });

      const text = `
Name: Valid Alpha Lead
Company: Alpha Corp
Email: valid@alpha.com
Phone: +1 555-100-2000

Name: Existing Duplicate Lead
Company: Dup Corp
Email: existing@alpha.com
Phone: +1 555-200-3000

Name: Crashing DB Lead
Company: Crash Corp
Email: crash@alpha.com
Phone: +1 555-300-4000

Name: Invalid Email Lead
Company: Invalid Corp
Email: this-is-not-an-email
Phone: +1 555-400-5000
`;

      const result = await importLeadsFromText({
        text,
        organizationId: "org_alpha",
        createdById: "user_alpha",
      });

      expect(result.success).toBe(true);
      expect(result.totalExtracted).toBe(4);
      expect(result.importedCount).toBe(1);
      expect(result.failedCount).toBe(3);
      expect(result.importedCount + result.failedCount).toBe(result.totalExtracted);

      // 1 imported lead
      expect(result.importedLeads.length).toBe(1);
      expect(result.importedLeads[0].name).toBe("Valid Alpha Lead");

      // 3 failed leads with distinct reasons
      const dupFailure = result.failedLeads.find(f => f.lead.name === "Existing Duplicate Lead");
      expect(dupFailure?.reason).toContain("already exists in your organization");

      const crashFailure = result.failedLeads.find(f => f.lead.name === "Crashing DB Lead");
      expect(crashFailure?.reason).toContain("Simulated database disk failure");

      const invalidFailure = result.failedLeads.find(f => f.lead.name === "Invalid Email Lead");
      expect(invalidFailure?.reason).toContain("Invalid email");
    });
  });
});
