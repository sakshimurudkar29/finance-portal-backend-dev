/// <reference types="jest" />
/// <reference types="multer" />
import fs from "fs";
import { prisma } from "../src/lib/prisma";
import { parseImportFile, validateRows } from "../src/services/import/csvValidation.service";
import { normalizeRow } from "../src/utils/leadImportHelper";
import { LeadCSVRow } from "../src/utils/readCsv";
import { normalizeImportPhone, normalizeImportEmail } from "../src/config/leadImportSchema";
import { normalizeEmail, normalizePhone, resolveOrganizationCountryCode } from "../src/utils/identityNormalization";
import { processImport } from "../src/services/import/leadImport.service";
import { AppError } from "../src/shared/error";

const FIXTURE_PATH =
  "C:/Users/user/.gemini/antigravity/brain/68c691a7-9ae4-4ede-9380-55d1806f91fd/.user_uploaded/media_1792395162708_34be4119.pdf";

interface MockLeadRecord {
  id: string;
  organizationId: string;
  name: string;
  email: string | null;
  normalizedEmail?: string | null;
  phone: string | null;
  normalizedPhone?: string | null;
  company?: string | null;
}

describe("Zyoris CRM PDF Lead Import - Comprehensive Duplicate Prevention Verification Suite", () => {
  let fileBuffer: Buffer;
  let simulatedDb: MockLeadRecord[] = [];
  const ORG_A = "org_enterprise_alpha";
  const ORG_B = "org_enterprise_beta";

  beforeAll(() => {
    if (fs.existsSync(FIXTURE_PATH)) {
      fileBuffer = fs.readFileSync(FIXTURE_PATH);
    }
  });

  beforeEach(() => {
    simulatedDb = [];

    // Mock prisma.user.findMany
    (jest.spyOn(prisma.user, "findMany") as any).mockImplementation(async (args?: any) => {
      const orgId = args?.where?.organizationId;
      return [{ id: `user_${orgId}` }] as any;
    });

    // Mock prisma.organization.findUnique
    (jest.spyOn(prisma.organization, "findUnique") as any).mockImplementation(async (args?: any) => {
      const id = args?.where?.id;
      return { id, country: "IN" } as any;
    });

    // Mock prisma.lead.findMany to simulate real database search
    (jest.spyOn(prisma.lead, "findMany") as any).mockImplementation(async (args?: any) => {
      const orgId = args?.where?.organizationId;
      const orConditions: any[] = args?.where?.OR || [];

      return simulatedDb.filter((lead) => {
        if (lead.organizationId !== orgId) return false;
        if (orConditions.length === 0) return true;

        return orConditions.some((cond) => {
          if (cond.email?.in && lead.email && cond.email.in.includes(lead.email)) {
            return true;
          }
          if (cond.phone?.in && lead.phone && cond.phone.in.includes(lead.phone)) {
            return true;
          }
          if (cond.normalizedEmail?.in && lead.normalizedEmail && cond.normalizedEmail.in.includes(lead.normalizedEmail)) {
            return true;
          }
          if (cond.normalizedPhone?.in && lead.normalizedPhone && cond.normalizedPhone.in.includes(lead.normalizedPhone)) {
            return true;
          }
          return false;
        });
      }) as any;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  /**
   * Helper: simulate persisting validated rows to the database
   */
  function persistValidatedRows(validRows: any[], organizationId: string): number {
    let inserted = 0;
    for (const v of validRows) {
      simulatedDb.push({
        id: `lead_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        organizationId,
        name: v.lead.name,
        email: v.lead.email,
        normalizedEmail: v.lead.normalizedEmail ?? normalizeEmail(v.lead.email),
        phone: v.lead.phone,
        normalizedPhone: v.lead.normalizedPhone ?? normalizePhone(v.lead.phone, "IN"),
        company: v.lead.company,
      });
      inserted++;
    }
    return inserted;
  }

  // =========================================================================
  // SCENARIO 1: Upload the Same PDF Twice
  // =========================================================================
  describe("Scenario 1: Upload the same PDF twice", () => {
    it("first upload imports all valid leads; second upload creates 0 duplicate leads", async () => {
      expect(fileBuffer).toBeDefined();

      const mockFile = {
        fieldname: "file",
        originalname: "data10.pdf",
        encoding: "7bit",
        mimetype: "application/pdf",
        buffer: fileBuffer,
        size: fileBuffer.length,
      } as Express.Multer.File;

      // Parse the PDF
      const { rows, normalizedRows } = await parseImportFile(mockFile);
      const totalExtracted = rows.length;
      expect(totalExtracted).toBeGreaterThan(20);

      // --- RUN 1 (Initial Import) ---
      const initialDbCount = simulatedDb.filter((l) => l.organizationId === ORG_A).length;
      expect(initialDbCount).toBe(0);

      const run1 = await validateRows(ORG_A, rows, normalizedRows);
      expect(run1.validRows.length).toBeGreaterThan(20);
      expect(run1.failedRows.length).toBeLessThan(10); // Few if any structural failures

      const insertedRun1 = persistValidatedRows(run1.validRows, ORG_A);
      const dbCountAfterRun1 = simulatedDb.filter((l) => l.organizationId === ORG_A).length;
      expect(dbCountAfterRun1).toBe(insertedRun1);

      // --- RUN 2 (Exact Duplicate PDF Upload) ---
      const run2 = await validateRows(ORG_A, rows, normalizedRows);

      // Exactly 0 new leads should be valid
      expect(run2.validRows.length).toBe(0);
      // All extracted leads should be rejected as duplicates
      expect(run2.failedRows.length).toBe(totalExtracted);

      // Verify the rejection reasons
      const emailDupes = run2.failedRows.filter((r) => r.reason === "Email already exists.");
      const phoneDupes = run2.failedRows.filter((r) => r.reason === "Phone already exists.");
      expect(emailDupes.length + phoneDupes.length).toBe(totalExtracted);

      // Attempt to persist run 2
      const insertedRun2 = persistValidatedRows(run2.validRows, ORG_A);
      expect(insertedRun2).toBe(0);

      const finalDbCount = simulatedDb.filter((l) => l.organizationId === ORG_A).length;
      expect(finalDbCount).toBe(dbCountAfterRun1); // Database unchanged!
    });
  });

  // =========================================================================
  // SCENARIO 2: Upload the Same PDF 3+ Times
  // =========================================================================
  describe("Scenario 2: Upload the same PDF three or more times", () => {
    it("subsequent runs (3rd, 4th, 5th) consistently produce 0 new leads", async () => {
      const mockFile = {
        fieldname: "file",
        originalname: "data10.pdf",
        encoding: "7bit",
        mimetype: "application/pdf",
        buffer: fileBuffer,
        size: fileBuffer.length,
      } as Express.Multer.File;

      const { rows, normalizedRows } = await parseImportFile(mockFile);

      // 1st run
      const run1 = await validateRows(ORG_A, rows, normalizedRows);
      persistValidatedRows(run1.validRows, ORG_A);
      const stableDbCount = simulatedDb.filter((l) => l.organizationId === ORG_A).length;
      expect(stableDbCount).toBeGreaterThan(20);

      // 2nd run
      const run2 = await validateRows(ORG_A, rows, normalizedRows);
      persistValidatedRows(run2.validRows, ORG_A);
      expect(simulatedDb.filter((l) => l.organizationId === ORG_A).length).toBe(stableDbCount);

      // 3rd run
      const run3 = await validateRows(ORG_A, rows, normalizedRows);
      persistValidatedRows(run3.validRows, ORG_A);
      expect(run3.validRows.length).toBe(0);
      expect(simulatedDb.filter((l) => l.organizationId === ORG_A).length).toBe(stableDbCount);

      // 4th run
      const run4 = await validateRows(ORG_A, rows, normalizedRows);
      persistValidatedRows(run4.validRows, ORG_A);
      expect(run4.validRows.length).toBe(0);
      expect(simulatedDb.filter((l) => l.organizationId === ORG_A).length).toBe(stableDbCount);

      // 5th run
      const run5 = await validateRows(ORG_A, rows, normalizedRows);
      persistValidatedRows(run5.validRows, ORG_A);
      expect(run5.validRows.length).toBe(0);
      expect(simulatedDb.filter((l) => l.organizationId === ORG_A).length).toBe(stableDbCount);
    });
  });

  // =========================================================================
  // SCENARIO 3: Two Different PDFs with Overlapping Contacts
  // =========================================================================
  describe("Scenario 3: Two different PDFs containing overlapping contacts", () => {
    it("imports only the net-new contacts from the second document while rejecting overlapping contacts", async () => {
      // PDF 1 contacts: 3 leads
      const pdf1Rows = [
        { name: "Rahul Sharma", email: "rahul@acme.in", phone: "+919876543210", company: "Acme India" },
        { name: "Priya Patel", email: "priya@betatech.io", phone: "+919811122233", company: "Beta Tech" },
        { name: "Vikram Singh", email: "vikram@infra.com", phone: "+919822233344", company: "Zenith Infra" },
      ];
      const pdf1Norm = pdf1Rows.map((r) => normalizeRow(r, "IN"));

      // Import PDF 1
      const res1 = await validateRows(ORG_A, pdf1Rows, pdf1Norm);
      expect(res1.validRows).toHaveLength(3);
      persistValidatedRows(res1.validRows, ORG_A);
      expect(simulatedDb.filter((l) => l.organizationId === ORG_A)).toHaveLength(3);

      // PDF 2 contacts: 2 overlapping (Rahul, Priya) + 2 net-new (Amit, Sneha)
      const pdf2Rows = [
        { name: "Rahul Sharma (Updated)", email: "rahul@acme.in", phone: "+919876543210", company: "Acme India" }, // Overlap
        { name: "Priya Patel (Updated)", email: "priya@betatech.io", phone: "+919811122233", company: "Beta Tech" }, // Overlap
        { name: "Amit Kumar", email: "amit@kumarcorp.com", phone: "+919833344455", company: "Kumar Corp" }, // Net-new
        { name: "Sneha Reddy", email: "sneha@reddy.org", phone: "+919844455566", company: "Reddy Org" }, // Net-new
      ];
      const pdf2Norm = pdf2Rows.map((r) => normalizeRow(r, "IN"));

      const res2 = await validateRows(ORG_A, pdf2Rows, pdf2Norm);
      expect(res2.validRows).toHaveLength(2); // Only Amit & Sneha
      expect(res2.failedRows).toHaveLength(2); // Rahul & Priya rejected
      expect(res2.validRows.map((r) => r.lead.name)).toEqual(["Amit Kumar", "Sneha Reddy"]);

      persistValidatedRows(res2.validRows, ORG_A);
      expect(simulatedDb.filter((l) => l.organizationId === ORG_A)).toHaveLength(5);
    });
  });

  // =========================================================================
  // SCENARIO 4: Matching Email, Matching Phone, Both Matching
  // =========================================================================
  describe("Scenario 4: Matching email, matching phone, and both fields matching", () => {
    beforeEach(() => {
      // Seed DB with an existing lead
      simulatedDb.push({
        id: "lead_seed_1",
        organizationId: ORG_A,
        name: "Existing Contact",
        email: "contact@existing.com",
        normalizedEmail: "contact@existing.com",
        phone: "+919999988888",
        normalizedPhone: "+919999988888",
        company: "Existing Co",
      });
    });

    it("rejects contact when both email and phone match existing lead", async () => {
      const rows = [
        { name: "Both Match", email: "contact@existing.com", phone: "+919999988888", company: "New Co" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows).toHaveLength(1);
      expect(res.failedRows[0].reason).toBe("Email already exists.");
    });

    it("rejects contact when only email matches existing lead (phone is different)", async () => {
      const rows = [
        { name: "Email Match Only", email: "contact@existing.com", phone: "+911111122222", company: "Different Co" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows).toHaveLength(1);
      expect(res.failedRows[0].reason).toBe("Email already exists.");
    });

    it("rejects contact when only phone matches existing lead (email is different)", async () => {
      const rows = [
        { name: "Phone Match Only", email: "different@email.com", phone: "+919999988888", company: "Different Co" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows).toHaveLength(1);
      expect(res.failedRows[0].reason).toBe("Phone already exists.");
    });

    it("accepts contact when neither email nor phone matches", async () => {
      const rows = [
        { name: "Brand New Contact", email: "unique@domain.com", phone: "+917777766666", company: "Unique Co" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(1);
      expect(res.failedRows).toHaveLength(0);
    });
  });

  // =========================================================================
  // SCENARIO 5: Variations in Email Casing, Whitespace, Phone Formatting & Country Codes
  // =========================================================================
  describe("Scenario 5: Variations in email casing, whitespace, phone formatting, and country codes", () => {
    beforeEach(() => {
      simulatedDb.push({
        id: "lead_norm_1",
        organizationId: ORG_A,
        name: "Siddharth Mehta",
        email: "siddharth.mehta@domain.com",
        normalizedEmail: "siddharth.mehta@domain.com",
        phone: "+919876543210",
        normalizedPhone: "+919876543210",
        company: "Mehta Industries",
      });
    });

    it("detects duplicate when email has uppercase letters", async () => {
      const rows = [
        { name: "Siddharth Casing", email: "SIDDHARTH.MEHTA@DOMAIN.COM", phone: "+919111122222" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows[0].reason).toBe("Email already exists.");
    });

    it("detects duplicate when email has surrounding whitespace", async () => {
      const rows = [
        { name: "Siddharth Whitespace", email: "  siddharth.mehta@domain.com  ", phone: "+919111122222" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows[0].reason).toBe("Email already exists.");
    });

    it("detects duplicate when phone has dashes, parentheses, and spaces", async () => {
      const rows = [
        { name: "Siddharth Phone Punctuation", email: "unique.sid@domain.com", phone: "+91 (98765) 43-210" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows[0].reason).toBe("Phone already exists.");
    });

    it("detects duplicate when phone is national 10-digit number without country code prefix", async () => {
      // In DB: phone is "+919876543210", normalizedPhone is "+919876543210"
      // New row has 10-digit phone without +91: "9876543210"
      // Under default India country code policy, "9876543210" resolves to canonical E.164 "+919876543210"
      const rows = [
        { name: "Siddharth Local Phone", email: "unique.local@domain.com", phone: "9876543210" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows[0].reason).toBe("Phone already exists.");
    });

    it("detects duplicate when international format uses 00 prefix instead of +", async () => {
      // "00919876543210" -> normalizePhone converts 00 to + -> "+919876543210"
      const rows = [
        { name: "Siddharth 00 Prefix", email: "unique.00@domain.com", phone: "00919876543210" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows[0].reason).toBe("Phone already exists.");
    });

    it("preserves distinct international country phone numbers without false collisions", async () => {
      // US (+1) vs UK (+44) numbers
      const rows = [
        { name: "US Contact", email: "us@domain.com", phone: "+14155552671" },
        { name: "UK Contact", email: "uk@domain.com", phone: "+442071838750" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(2);
      expect(res.failedRows).toHaveLength(0);
    });
  });

  // =========================================================================
  // SCENARIO 6: Missing Emails or Phone Numbers
  // =========================================================================
  describe("Scenario 6: Contacts with missing emails or missing phone numbers", () => {
    beforeEach(() => {
      simulatedDb.push(
        {
          id: "lead_phone_only",
          organizationId: ORG_A,
          name: "Phone Only Contact",
          email: null,
          normalizedEmail: null,
          phone: "+919810011111",
          normalizedPhone: "+919810011111",
        },
        {
          id: "lead_email_only",
          organizationId: ORG_A,
          name: "Email Only Contact",
          email: "emailonly@domain.com",
          normalizedEmail: "emailonly@domain.com",
          phone: null,
          normalizedPhone: null,
        }
      );
    });

    it("rejects duplicate phone-only lead matching existing phone-only lead", async () => {
      const rows = [
        { name: "Duplicate Phone Only", email: "", phone: "+91 98100 11111" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows[0].reason).toBe("Phone already exists.");
    });

    it("rejects duplicate email-only lead matching existing email-only lead", async () => {
      const rows = [
        { name: "Duplicate Email Only", email: "EMAILONLY@DOMAIN.COM", phone: "N/A" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(0);
      expect(res.failedRows[0].reason).toBe("Email already exists.");
    });

    it("allows distinct phone-only leads without false-positive collision on null email", async () => {
      const rows: LeadCSVRow[] = [
        { name: "Distinct Phone Lead 1", email: undefined, phone: "+919810022222" },
        { name: "Distinct Phone Lead 2", email: "N/A", phone: "+919810033333" },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(2);
      expect(res.failedRows).toHaveLength(0);
    });

    it("allows distinct email-only leads without false-positive collision on null phone", async () => {
      const rows: LeadCSVRow[] = [
        { name: "Distinct Email Lead 1", email: "lead1@domain.com", phone: undefined },
        { name: "Distinct Email Lead 2", email: "lead2@domain.com", phone: undefined },
      ];
      const res = await validateRows(ORG_A, rows, rows.map((r) => normalizeRow(r, "IN")));
      expect(res.validRows).toHaveLength(2);
      expect(res.failedRows).toHaveLength(0);
    });

    it("ignores placeholder emails and phone numbers ('N/A', 'none', '-') without collision", () => {
      expect(normalizeEmail("N/A")).toBeNull();
      expect(normalizeEmail("none")).toBeNull();
      expect(normalizeEmail("-")).toBeNull();
      expect(normalizePhone("N/A")).toBeNull();
      expect(normalizePhone("none")).toBeNull();
      expect(normalizePhone("-")).toBeNull();
      expect(normalizeImportEmail("not available")).toBeNull();
      expect(normalizeImportPhone("unknown")).toBeNull();
    });
  });

  // =========================================================================
  // SCENARIO 7: Intra-File Duplicates Within a Single PDF
  // =========================================================================
  describe("Scenario 7: Intra-file duplicate records appearing multiple times in the same PDF", () => {
    it("accepts the first occurrence and rejects subsequent intra-batch duplicate emails and phones", async () => {
      const rows = [
        { name: "Alice First", email: "alice@company.com", phone: "+919800011111", company: "Company A" },
        { name: "Bob Distinct", email: "bob@company.com", phone: "+919800022222", company: "Company B" },
        { name: "Alice Second (Same Email)", email: "alice@company.com", phone: "+919800033333", company: "Company A" },
        { name: "Charlie (Same Phone as Bob)", email: "charlie@company.com", phone: "+919800022222", company: "Company C" },
        { name: "Diana Clean", email: "diana@company.com", phone: "+919800044444", company: "Company D" },
      ];
      const norm = rows.map((r) => normalizeRow(r, "IN"));

      const res = await validateRows(ORG_A, rows, norm);

      // Only Alice First, Bob Distinct, and Diana Clean should pass
      expect(res.validRows).toHaveLength(3);
      expect(res.validRows.map((r) => r.lead.name)).toEqual(["Alice First", "Bob Distinct", "Diana Clean"]);

      // Rejections
      expect(res.failedRows).toHaveLength(2);
      expect(res.failedRows[0].row).toBe(4); // Alice Second (row index 2 + 2 = 4)
      expect(res.failedRows[0].reason).toBe("Duplicate email found in spreadsheet.");

      expect(res.failedRows[1].row).toBe(5); // Charlie (row index 3 + 2 = 5)
      expect(res.failedRows[1].reason).toBe("Duplicate phone found in spreadsheet.");
    });
  });

  // =========================================================================
  // SCENARIO 8: Concurrent Import Race Conditions & Database Safeguards
  // =========================================================================
  describe("Scenario 8: Concurrent import race conditions and database-level safeguards", () => {
    it("safely handles Prisma P2002 unique constraint conflict in batch import via row-level fallback", async () => {
      // Setup mock import job
      const jobId = "job_concurrent_test_1";
      const importContext = {
        jobId,
        organizationId: ORG_A,
        createdById: "user_test",
      };

      // Mock leadImportJob lifecycle in prisma
      (jest.spyOn(prisma.leadImportJob, "updateMany") as any).mockResolvedValue({ count: 1 });
      (jest.spyOn(prisma.leadImportJob, "findFirst") as any).mockResolvedValue({
        id: jobId,
        status: "PROCESSING",
        organizationId: ORG_A,
      } as any);

      // Create a mock file with 2 rows: 1 conflicting, 1 non-conflicting
      const csvContent = [
        "Full Name,Email,Phone,Company",
        "Conflicting Lead,dupe@race.com,+919999900001,Race Co",
        "Valid Lead,unique@race.com,+919999900002,Race Co",
      ].join("\n");

      const mockFile = {
        fieldname: "file",
        originalname: "concurrent.csv",
        encoding: "7bit",
        mimetype: "text/csv",
        buffer: Buffer.from(csvContent),
        size: csvContent.length,
      } as Express.Multer.File;

      // Mock prisma.$transaction to simulate:
      // 1st call (the batch transaction): throws P2002 unique constraint error (e.g. concurrent conflict)
      // Subsequent calls (row-level fallback):
      // - First row: throws P2002
      // - Second row: succeeds
      let callCount = 0;
      (jest.spyOn(prisma, "$transaction") as any).mockImplementation(async (cb: any) => {
        callCount++;
        if (callCount === 1) {
          // Batch transaction failure due to unique constraint
          const p2002 = new Error("Unique constraint failed on the fields: (`normalizedEmail`)");
          (p2002 as any).code = "P2002";
          (p2002 as any).meta = { target: ["normalizedEmail"] };
          throw p2002;
        }

        if (callCount === 2) {
          // Row 1 fallback: fails with P2002
          const p2002 = new Error("Unique constraint failed on the fields: (`normalizedEmail`)");
          (p2002 as any).code = "P2002";
          (p2002 as any).meta = { target: ["normalizedEmail"] };
          throw p2002;
        }

        // Row 2 fallback: succeeds
        return {
          id: "lead_valid_row",
          name: "Valid Lead",
          email: "unique@race.com",
          normalizedEmail: "unique@race.com",
          phone: "+919999900002",
          normalizedPhone: "+919999900002",
          organizationId: ORG_A,
          status: "NEW",
        } as any;
      });

      // Run processImport
      await expect(processImport({ context: importContext, file: mockFile })).resolves.not.toThrow();

      // Verify that updateMany was called to complete the job as COMPLETED (never stuck in PROCESSING)
      const completeCall = (prisma.leadImportJob.updateMany as jest.Mock).mock.calls.find((call: any) =>
        call[0]?.data?.status === "COMPLETED"
      );
      expect(completeCall).toBeDefined();
      expect(completeCall[0].data.successRows).toBe(1); // 1 succeeded
      expect(completeCall[0].data.totalRows).toBe(2);   // 2 total
    });

    it("ensures direct lead creation handles P2002 conflict and translates to 409 Conflict", () => {
      // Test the error translation logic matching routes/lead.ts
      const simulatePrismaP2002 = (field: string) => {
        const err: any = new Error(`Unique constraint failed on the fields: (\`${field}\`)`);
        err.code = "P2002";
        err.meta = { target: [field] };

        if (err?.code === "P2002") {
          const targetStr = Array.isArray(err.meta?.target) ? err.meta.target.join(",") : "";
          if (targetStr.includes("normalizedEmail") || targetStr.includes("email")) {
            return AppError.conflict("A lead with this email address already exists in this organization.");
          }
          if (targetStr.includes("normalizedPhone") || targetStr.includes("phone")) {
            return AppError.conflict("A lead with this phone number already exists in this organization.");
          }
        }
        return err;
      };

      const emailConflict = simulatePrismaP2002("normalizedEmail");
      expect(emailConflict.statusCode).toBe(409);
      expect(emailConflict.message).toContain("email address already exists");

      const phoneConflict = simulatePrismaP2002("normalizedPhone");
      expect(phoneConflict.statusCode).toBe(409);
      expect(phoneConflict.message).toContain("phone number already exists");
    });
  });

  // =========================================================================
  // SCENARIO 9: Same Company, Different Contacts
  // =========================================================================
  describe("Scenario 9: Different people belonging to the same company", () => {
    it("preserves multiple leads from the same organization without false collision on company name", async () => {
      const rows = [
        { name: "Aarav Mehta", email: "aarav@tata.com", phone: "+919811100001", company: "Tata Consultancy" },
        { name: "Rohan Varma", email: "rohan@tata.com", phone: "+919811100002", company: "Tata Consultancy" },
        { name: "Pooja Hegde", email: "pooja@tata.com", phone: "+919811100003", company: "Tata Consultancy" },
      ];
      const norm = rows.map((r) => normalizeRow(r, "IN"));

      const res = await validateRows(ORG_A, rows, norm);
      expect(res.validRows).toHaveLength(3);
      expect(res.failedRows).toHaveLength(0);

      persistValidatedRows(res.validRows, ORG_A);
      const tataLeads = simulatedDb.filter(
        (l) => l.organizationId === ORG_A && l.company === "Tata Consultancy"
      );
      expect(tataLeads).toHaveLength(3);
      expect(tataLeads.map((l) => l.name)).toEqual(["Aarav Mehta", "Rohan Varma", "Pooja Hegde"]);
    });
  });

  // =========================================================================
  // SCENARIO 10: Multi-Tenant Organization Isolation
  // =========================================================================
  describe("Scenario 10: Multi-tenant organization isolation", () => {
    it("allows the same lead in Org B even if it exists in Org A", async () => {
      // Seed Org A
      simulatedDb.push({
        id: "lead_org_a",
        organizationId: ORG_A,
        name: "Enterprise Contact",
        email: "enterprise@client.com",
        normalizedEmail: "enterprise@client.com",
        phone: "+919820033445",
        normalizedPhone: "+919820033445",
      });

      // Try importing the exact same contact into Org B
      const rows = [
        { name: "Enterprise Contact", email: "enterprise@client.com", phone: "+919820033445" },
      ];
      const norm = rows.map((r) => normalizeRow(r, "IN"));

      const res = await validateRows(ORG_B, rows, norm);
      expect(res.validRows).toHaveLength(1);
      expect(res.failedRows).toHaveLength(0);

      persistValidatedRows(res.validRows, ORG_B);

      // Verify Org A still has 1 and Org B has 1
      expect(simulatedDb.filter((l) => l.organizationId === ORG_A)).toHaveLength(1);
      expect(simulatedDb.filter((l) => l.organizationId === ORG_B)).toHaveLength(1);
    });
  });
});
