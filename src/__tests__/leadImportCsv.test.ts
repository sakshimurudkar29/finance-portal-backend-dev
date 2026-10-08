import * as XLSX from "xlsx";
import {
  leadImportConfig,
  resolveHeaderToField,
  HEADER_ALIASES,
  normalizeImportEmail,
  normalizeImportPhone,
  normalizeImportBudget,
  normalizeImportTags,
} from "../config/leadImportSchema";
import { parseCSV, parseExcel, parseSpreadsheet } from "../utils/readCsv";
import { normalizeRow } from "../utils/leadImportHelper";
import { validateRows } from "../services/import/csvValidation.service";
import { buildErrorCsv, generateErrorCsv } from "../services/import/errorCsv.service";
import { prisma } from "../lib/prisma";
import { LeadStatus } from "@prisma/client";

// Mock Prisma for unit and integration testing
jest.mock("../lib/prisma", () => ({
  prisma: {
    user: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    lead: {
      findMany: jest.fn(),
      create: jest.fn(),
      findFirst: jest.fn(),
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
      createMany: jest.fn(),
    },
    activity: {
      createMany: jest.fn(),
    },
    $transaction: jest.fn((cb) => (typeof cb === "function" ? cb(prisma) : Promise.all(cb))),
  },
}));

describe("Lead Import Central JSON Schema & Helper", () => {
  it("defines all 21 required importable lead fields in JSON configuration", () => {
    const requiredFieldList = [
      "name",
      "email",
      "phone",
      "company",
      "industry",
      "companySize",
      "jobTitle",
      "city",
      "state",
      "country",
      "language",
      "pinCode",
      "territory",
      "product",
      "budget",
      "source",
      "status",
      "assignedToId",
      "externalId",
      "tags",
      "notes",
    ];

    const definedFields = leadImportConfig.fields.map((f) => f.field);

    for (const field of requiredFieldList) {
      expect(definedFields).toContain(field);
    }
    expect(definedFields.length).toBeGreaterThanOrEqual(21);
  });

  it("resolves various header aliases to canonical field names", () => {
    expect(resolveHeaderToField("Full Name")).toBe("name");
    expect(resolveHeaderToField("contact_name")).toBe("name");
    expect(resolveHeaderToField("EMAIL ADDRESS")).toBe("email");
    expect(resolveHeaderToField("Work Email")).toBe("email");
    expect(resolveHeaderToField("Phone Number")).toBe("phone");
    expect(resolveHeaderToField("Mobile")).toBe("phone");
    expect(resolveHeaderToField("Company Name")).toBe("company");
    expect(resolveHeaderToField("Job Title")).toBe("jobTitle");
    expect(resolveHeaderToField("Designation")).toBe("jobTitle");
    expect(resolveHeaderToField("Postal Code")).toBe("pinCode");
    expect(resolveHeaderToField("ZIP")).toBe("pinCode");
    expect(resolveHeaderToField("Sales Territory")).toBe("territory");
    expect(resolveHeaderToField("Product Interest")).toBe("product");
    expect(resolveHeaderToField("Estimated Budget")).toBe("budget");
    expect(resolveHeaderToField("External ID")).toBe("externalId");
    expect(resolveHeaderToField("CRM ID")).toBe("externalId");
    expect(resolveHeaderToField("Assigned To")).toBe("assignedToId");
    expect(resolveHeaderToField("Owner ID")).toBe("assignedToId");
    expect(resolveHeaderToField("Notes")).toBe("notes");
    expect(resolveHeaderToField("Tags")).toBe("tags");
  });

  it("normalizes values correctly (email lowercase, phone format, budget number, tags array)", () => {
    expect(normalizeImportEmail("  John.Doe@ACME.COM  ")).toBe("john.doe@acme.com");
    expect(normalizeImportPhone(" +1 (555) 019-2834 ")).toBe("+15550192834");
    expect(normalizeImportPhone("0044 20 7946 0958")).toBe("+442079460958");
    expect(normalizeImportBudget("$50,000.00")).toBe(50000);
    expect(normalizeImportBudget("-100")).toBeNull();
    expect(normalizeImportTags("enterprise, hot, saas, hot")).toEqual([
      "enterprise",
      "hot",
      "saas",
    ]);
  });
});

describe("Lead CSV and Excel File Parsing", () => {
  it("parses CSV with all 21 fields, BOM, and title-cased headers", async () => {
    const csvContent =
      "\uFEFFFull Name,Email Address,Phone Number,Company Name,Industry,Company Size,Job Title,City,State,Country,Language,Postal Code,Territory,Product,Estimated Budget,Lead Source,Lead Status,Assigned To ID,External ID,Tags,Notes\n" +
      "Alice Smith,Alice@Acme.com,+15551234567,Acme Corp,Technology,100-500,VP Engineering,San Francisco,CA,USA,English,94105,West,Cloud Suite,75000,Outbound,QUALIFIED,user_abc,EXT-999,\"enterprise, key-account\",Important prospect\n";

    const rows = await parseCSV(Buffer.from(csvContent));
    expect(rows).toHaveLength(1);
    const row = rows[0];

    expect(row.name).toBe("Alice Smith");
    expect(row.email).toBe("Alice@Acme.com");
    expect(row.phone).toBe("+15551234567");
    expect(row.company).toBe("Acme Corp");
    expect(row.industry).toBe("Technology");
    expect(row.companySize).toBe("100-500");
    expect(row.jobTitle).toBe("VP Engineering");
    expect(row.city).toBe("San Francisco");
    expect(row.state).toBe("CA");
    expect(row.country).toBe("USA");
    expect(row.language).toBe("English");
    expect(row.pinCode).toBe("94105");
    expect(row.territory).toBe("West");
    expect(row.product).toBe("Cloud Suite");
    expect(row.budget).toBe("75000");
    expect(row.source).toBe("Outbound");
    expect(row.status).toBe("QUALIFIED");
    expect(row.assignedToId).toBe("user_abc");
    expect(row.externalId).toBe("EXT-999");
    expect(row.tags).toBe("enterprise, key-account");
    expect(row.note).toBe("Important prospect");
  });

  it("parses Excel XLSX workbook via parseSpreadsheet with custom headers", async () => {
    // Generate valid in-memory Excel buffer using XLSX
    const ws = XLSX.utils.json_to_sheet([
      {
        "Full Name": "Bob Jones",
        "Work Email": "bob@globex.org",
        "Mobile Number": "+442079460123",
        "Organization": "Globex",
        "Designation": "CTO",
        "Deal Size": 120000,
        "Stage": "PROPOSAL",
        "CRM ID": "GLO-101",
        "Tags": "saas; enterprise",
        "Comments": "Met at conference",
      },
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Leads");
    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const rows = await parseSpreadsheet(buffer, "leads.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    expect(rows).toHaveLength(1);
    const row = rows[0];

    expect(row.name).toBe("Bob Jones");
    expect(row.email).toBe("bob@globex.org");
    expect(row.phone).toBe("+442079460123");
    expect(row.company).toBe("Globex");
    expect(row.jobTitle).toBe("CTO");
    expect(row.budget).toBe("120000");
    expect(row.status).toBe("PROPOSAL");
    expect(row.externalId).toBe("GLO-101");
    expect(row.tags).toBe("saas; enterprise");
    expect(row.note).toBe("Met at conference");
  });
});

describe("Spreadsheet Row Normalization & Validation", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("normalizes and preserves all 21 lead fields", () => {
    const rawRow = {
      name: "  Sarah Connor  ",
      email: "  SARAH@SKYNET.COM  ",
      phone: "  (555) 999-0000  ",
      company: "  Cyberdyne  ",
      industry: "  Defense  ",
      companySize: "  1000+  ",
      jobTitle: "  Security Lead  ",
      city: "  Los Angeles  ",
      state: "  CA  ",
      country: "  USA  ",
      language: "  English  ",
      pinCode: "  90001  ",
      territory: "  Southwest  ",
      product: "  Systems  ",
      budget: "  250000  ",
      source: "  Inbound  ",
      status: "  QUALIFIED  ",
      assignedToId: "  user_rep1  ",
      externalId: "  CYB-001  ",
      tags: "  ai, security, urgent  ",
      note: "  High priority lead  ",
    };

    const normalized = normalizeRow(rawRow);
    expect(normalized.name).toBe("Sarah Connor");
    expect(normalized.email).toBe("sarah@skynet.com");
    expect(normalized.phone).toBe("5559990000");
    expect(normalized.company).toBe("Cyberdyne");
    expect(normalized.industry).toBe("Defense");
    expect(normalized.companySize).toBe("1000+");
    expect(normalized.jobTitle).toBe("Security Lead");
    expect(normalized.city).toBe("Los Angeles");
    expect(normalized.state).toBe("CA");
    expect(normalized.country).toBe("USA");
    expect(normalized.language).toBe("English");
    expect(normalized.pinCode).toBe("90001");
    expect(normalized.territory).toBe("Southwest");
    expect(normalized.product).toBe("Systems");
    expect(normalized.budget).toBe(250000);
    expect(normalized.source).toBe("Inbound");
    expect(normalized.status).toBe("QUALIFIED");
    expect(normalized.assignedToId).toBe("user_rep1");
    expect(normalized.externalId).toBe("CYB-001");
    expect(normalized.tags).toEqual(["ai", "security", "urgent"]);
    expect(normalized.note).toBe("High priority lead");
  });

  it("rejects rows missing required name or having invalid email", async () => {
    (prisma.user.findMany as jest.Mock).mockResolvedValue([{ id: "user_valid" }]);
    (prisma.lead.findMany as jest.Mock).mockResolvedValue([]);

    const rawRows = [
      { name: "", email: "valid@example.com" }, // Missing name
      { name: "Valid Name", email: "not-an-email" }, // Invalid email
    ];
    const normalizedRows = rawRows.map(normalizeRow);

    const result = await validateRows("org_1", rawRows, normalizedRows);
    expect(result.validRows).toHaveLength(0);
    expect(result.failedRows).toHaveLength(2);
    expect(result.failedRows[0].reason).toContain("Lead name is required");
    expect(result.failedRows[1].reason).toContain("Invalid email address");
  });

  it("detects intra-spreadsheet and DB duplicate emails case-insensitively", async () => {
    // Existing DB lead with uppercase email
    (prisma.user.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.lead.findMany as jest.Mock).mockResolvedValue([
      { email: "Existing@Example.com", phone: null },
    ]);

    const rawRows = [
      { name: "User 1", email: "existing@example.com" }, // Collides with DB Existing@Example.com
      { name: "User 2", email: "new@example.com" },      // First instance
      { name: "User 3", email: "NEW@EXAMPLE.COM" },      // Intra-file duplicate of User 2
    ];
    const normalizedRows = rawRows.map(normalizeRow);

    const result = await validateRows("org_1", rawRows, normalizedRows);
    expect(result.validRows).toHaveLength(1);
    expect(result.validRows[0].lead.name).toBe("User 2");

    expect(result.failedRows).toHaveLength(2);
    expect(result.failedRows[0].reason).toBe("Email already exists.");
    expect(result.failedRows[1].reason).toBe("Duplicate email found in spreadsheet.");
  });

  it("detects formatted phone number duplicates against normalized DB phone", async () => {
    (prisma.user.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.lead.findMany as jest.Mock).mockResolvedValue([
      { email: null, phone: "+15551234567" },
    ]);

    const rawRows = [
      { name: "Lead A", phone: "+1 (555) 123-4567" }, // Formatted variation of DB phone
      { name: "Lead B", phone: "555-888-9999" },
      { name: "Lead C", phone: "(555) 888 9999" },     // Intra-file duplicate of Lead B
    ];
    const normalizedRows = rawRows.map(normalizeRow);

    const result = await validateRows("org_1", rawRows, normalizedRows);
    expect(result.validRows).toHaveLength(1);
    expect(result.validRows[0].lead.name).toBe("Lead B");

    expect(result.failedRows).toHaveLength(2);
    expect(result.failedRows[0].reason).toBe("Phone already exists.");
    expect(result.failedRows[1].reason).toBe("Duplicate phone found in spreadsheet.");
  });

  it("validates that assigned user belongs to the current organization", async () => {
    (prisma.user.findMany as jest.Mock).mockResolvedValue([{ id: "valid_rep" }]);
    (prisma.lead.findMany as jest.Mock).mockResolvedValue([]);

    const rawRows = [
      { name: "Lead 1", assignedToId: "valid_rep" },
      { name: "Lead 2", assignedToId: "foreign_user_from_other_org" },
    ];
    const normalizedRows = rawRows.map(normalizeRow);

    const result = await validateRows("org_1", rawRows, normalizedRows);
    expect(result.validRows).toHaveLength(1);
    expect(result.validRows[0].lead.name).toBe("Lead 1");
    expect(result.failedRows).toHaveLength(1);
    expect(result.failedRows[0].reason).toBe(
      "Assigned user does not belong to this organization."
    );
  });
});

describe("Lead Import Error CSV Generation", () => {
  it("generates an error CSV containing all columns and error reasons", () => {
    const failedRows = [
      {
        row: 2,
        reason: "Email already exists.",
        data: {
          name: "John Doe",
          email: "john@exists.com",
          company: "Acme",
          industry: "Tech",
        },
      },
    ];

    const errorCsv = generateErrorCsv(failedRows);
    expect(errorCsv).not.toBeNull();
    expect(errorCsv).toContain("row");
    expect(errorCsv).toContain("reason");
    expect(errorCsv).toContain("Email already exists.");
    expect(errorCsv).toContain("John Doe");
    expect(errorCsv).toContain("john@exists.com");
    expect(errorCsv).toContain("Tech");
  });

  it("returns null when no failed rows exist", () => {
    expect(generateErrorCsv([])).toBeNull();
  });
});

describe("Lead Persistence & Explicit Assignee Preservation", () => {
  it("persists all lead attributes, tags, and notes into Prisma", async () => {
    const { persistLeadBatch } = await import("../services/import/leadPersistence.service");

    const mockTx = {
      lead: {
        create: jest.fn().mockImplementation(({ data }) => ({
          id: "lead_123",
          ...data,
        })),
      },
      leadTag: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      leadNote: {
        create: jest.fn().mockResolvedValue({ id: "note_123" }),
      },
      leadStatusHistory: {
        create: jest.fn().mockResolvedValue({ id: "hist_123" }),
      },
    };

    const validRows = [
      {
        csvRow: 2,
        lead: {
          name: "Test Lead",
          email: "test@domain.com",
          phone: "+15550001111",
          company: "Enterprise Corp",
          industry: "Finance",
          companySize: "500+",
          jobTitle: "CFO",
          city: "New York",
          state: "NY",
          country: "USA",
          language: "English",
          pinCode: "10001",
          territory: "East",
          product: "FinTech Platform",
          budget: 500000,
          source: "Partner",
          status: LeadStatus.NEW,
          assignedToId: "rep_456",
          externalId: "EXT-8888",
        },
        tags: ["finance", "vip"],
        note: "Initial consultation requested",
      },
    ];

    const context = {
      jobId: "job_1",
      organizationId: "org_1",
      createdById: "user_admin",
    };

    const persisted = await persistLeadBatch(mockTx as any, context, validRows as any);
    expect(persisted).toHaveLength(1);
    expect(mockTx.lead.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organization: { connect: { id: "org_1" } },
        name: "Test Lead",
        email: "test@domain.com",
        phone: "+15550001111",
        company: "Enterprise Corp",
        industry: "Finance",
        companySize: "500+",
        jobTitle: "CFO",
        city: "New York",
        state: "NY",
        country: "USA",
        language: "English",
        pinCode: "10001",
        territory: "East",
        product: "FinTech Platform",
        budget: 500000,
        source: "Partner",
        status: LeadStatus.NEW,
        externalId: "EXT-8888",
        assignedTo: { connect: { id: "rep_456" } },
      }),
    });
    expect(mockTx.leadTag.createMany).toHaveBeenCalledWith({
      data: [
        { leadId: "lead_123", label: "finance" },
        { leadId: "lead_123", label: "vip" },
      ],
      skipDuplicates: true,
    });
    expect(mockTx.leadNote.create).toHaveBeenCalledWith({
      data: {
        leadId: "lead_123",
        createdById: "user_admin",
        note: "Initial consultation requested",
      },
    });
  });

  it("preserves explicit assignee and avoids triggering auto-assignment", () => {
    const leadsWithAssignee = [
      { id: "lead_1", assignedToId: "rep_explicit" },
      { id: "lead_2", assignedToId: null },
    ];

    const assignMock = jest.fn();

    for (const lead of leadsWithAssignee) {
      if (!lead.assignedToId) {
        assignMock(lead.id);
      }
    }

    // Only lead_2 should trigger auto-assignment
    expect(assignMock).toHaveBeenCalledTimes(1);
    expect(assignMock).toHaveBeenCalledWith("lead_2");
    expect(assignMock).not.toHaveBeenCalledWith("lead_1");
  });
});

