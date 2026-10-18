/// <reference types="jest" />
/// <reference types="multer" />
const pdf = require("pdf-parse");
import { extractLeadsFromUnstructuredFile } from "../src/services/import/aiExtraction.service";
import { parseImportFile, validateRows } from "../src/services/import/csvValidation.service";
import { getImportProgress, failImport } from "../src/services/import/progress.service";
import { normalizeRow } from "../src/utils/leadImportHelper";
import { whatsAppAiService } from "../src/services/ai/whatsAppAi.service";
import { communicationIntelligenceService } from "../src/services/ai/communicationIntelligence.service";
import { MeetingPreparationService } from "../src/services/sales/meetingPreparation.service";
import { MeetingTranscriptService } from "../src/services/sales/meetingTranscript.service";
import { modelRouter } from "../src/services/ai/core/modelRouter";

type UploadFileInput = Parameters<typeof parseImportFile>[0];

jest.mock("pdf-parse", () => jest.fn());

describe("Bulk Import Leads PDF & Live API Regression Suite", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("1. PDF Lead Extraction (extractLeadsFromUnstructuredFile & parseImportFile)", () => {
    it("extracts leads from pipe-delimited PDF table rows with full canonical header mapping", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: [
          "Full Name | Email Address | Mobile Number | Company Name | City | Budget",
          "Rahul Sharma | rahul@acme.in | +91 98765 43210 | Acme India | Mumbai | 150000",
          "Priya Patel | priya@betatech.io | 9811122233 | Beta Tech | Bengaluru | 250000",
        ].join("\n"),
      });

      const file = {
        originalname: "leads_table.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 mock"),
      } as unknown as UploadFileInput;

      const { rows, normalizedRows } = await parseImportFile(file);

      expect(rows).toHaveLength(2);
      expect(normalizedRows[0]).toMatchObject({
        name: "Rahul Sharma",
        email: "rahul@acme.in",
        phone: "+919876543210",
        company: "Acme India",
        city: "Mumbai",
        budget: 150000,
      });
      expect(normalizedRows[1]).toMatchObject({
        name: "Priya Patel",
        email: "priya@betatech.io",
        company: "Beta Tech",
        city: "Bengaluru",
        budget: 250000,
      });
    });

    it("extracts leads from stacked-cell PDF tables (one cell per line) including phone-only leads without emails", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: [
          "Name",
          "Phone",
          "Company",
          "City",
          "Vikram Singh",
          "+91 98765 43210",
          "Zenith Infra",
          "Delhi",
          "Neha Gupta",
          "09812345678",
          "Horizon Logistics",
          "Pune",
        ].join("\n"),
      });

      const file = {
        originalname: "stacked_leads.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 stacked"),
      } as unknown as UploadFileInput;

      const rows = await extractLeadsFromUnstructuredFile(file);

      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        name: "Vikram Singh",
        phone: "+91 98765 43210",
        company: "Zenith Infra",
        city: "Delhi",
      });
      expect(rows[1]).toMatchObject({
        name: "Neha Gupta",
        phone: "09812345678",
        company: "Horizon Logistics",
        city: "Pune",
      });
    });

    it("extracts leads from key-value labeled PDF blocks", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: [
          "Name: Biswarup Chatterjee",
          "Phone: 7980539464",
          "Company: Zyoris Labs",
          "City: Kolkata",
          "",
          "Name = Ananya Roy  Phone = 9830011223  Email = ananya@royenterprises.com  Company = Roy Enterprises",
        ].join("\n"),
      });

      const file = {
        originalname: "kv_leads.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 kv"),
      } as unknown as UploadFileInput;

      const rows = await extractLeadsFromUnstructuredFile(file);

      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        name: "Biswarup Chatterjee",
        phone: "7980539464",
        company: "Zyoris Labs",
        city: "Kolkata",
      });
      expect(rows[1]).toMatchObject({
        name: "Ananya Roy",
        phone: "9830011223",
        email: "ananya@royenterprises.com",
        company: "Roy Enterprises",
      });
    });

    it("extracts phone-only and email+phone leads from freeform contact lines", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: [
          "1. Rohan Verma | +91 98201 12233 | Crest Solutions",
          "2. Meera Nair | meera@nairgroup.in | 9845098450 | Nair Group",
        ].join("\n"),
      });

      const file = {
        originalname: "contact_list.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 list"),
      } as unknown as UploadFileInput;

      const rows = await extractLeadsFromUnstructuredFile(file);

      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({
        name: "Rohan Verma",
        phone: "+91 98201 12233",
        company: "Crest Solutions",
      });
      expect(rows[1]).toMatchObject({
        name: "Meera Nair",
        email: "meera@nairgroup.in",
        phone: "9845098450",
        company: "Nair Group",
      });
    });

    it("throws a clear error message when a scanned/image-only PDF has no extractable text", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: "   \n  \t ",
      });

      const file = {
        originalname: "scanned_image.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 scanned"),
      } as unknown as UploadFileInput;

      await expect(extractLeadsFromUnstructuredFile(file)).rejects.toThrow(
        "No readable text could be extracted from this PDF. It appears to be a scanned or image-only PDF without selectable text. OCR is required but unavailable. Please upload a text-based PDF, CSV, or Excel file."
      );
    });

    it("throws the exact UI error message when readable text is present in PDF but contains no valid lead records", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: "Internal Company Policy Document\nAll employees must complete compliance training by Q4.\nSection 1: Work Hours\nSection 2: Code of Conduct",
      });

      const file = {
        originalname: "policy_document.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 policy"),
      } as unknown as UploadFileInput;

      await expect(extractLeadsFromUnstructuredFile(file)).rejects.toThrow(
        "No readable lead records could be retrieved from this PDF. Please ensure the PDF contains contact text or table rows."
      );
    });

    it("extracts multiline wrapped table rows with irregular spacing and maps website and address", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: [
          "Full Name | Mobile Number | Company Name | City | Website | Street Address",
          "Rahul Sharma | +91 98765 43210 | Acme India Tech",
          "Solutions Private Limited | Mumbai | https://acme.in | 123 Tech Park, Andheri East",
          "Vikramaditya Roy | 9811122233 | Zenith Global | Bengaluru | https://zenith.org | Outer Ring Road",
        ].join("\n"),
      });

      const file = {
        originalname: "wrapped_table.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 wrapped"),
      } as unknown as UploadFileInput;

      const rows = await extractLeadsFromUnstructuredFile(file);

      expect(rows).toHaveLength(2);
      expect(rows[0].name).toBe("Rahul Sharma");
      expect(rows[0].phone).toBe("+91 98765 43210");
      expect(rows[0].company).toContain("Acme India Tech");
      expect(rows[0].customFields?.website).toBe("https://acme.in");
      expect(rows[0].customFields?.address).toContain("123 Tech Park");
      expect(rows[1].name).toBe("Vikramaditya Roy");
      expect(rows[1].customFields?.website).toBe("https://zenith.org");
    });

    it("extracts leads from headerless delimited table rows", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: [
          "Rahul Sharma | rahul@acme.in | +91 9876543210 | Acme India | Mumbai",
          "Priya Patel | priya@betatech.io | 9811122233 | Beta Tech | Bengaluru",
          "Vikram Singh | vikram@infra.com | +91 9876543210 | Zenith Infra | Delhi",
        ].join("\n"),
      });

      const file = {
        originalname: "headerless_table.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 headerless"),
      } as unknown as UploadFileInput;

      const rows = await extractLeadsFromUnstructuredFile(file);

      expect(rows).toHaveLength(3);
      expect(rows[0].name).toBe("Rahul Sharma");
      expect(rows[0].email).toBe("rahul@acme.in");
      expect(rows[1].name).toBe("Priya Patel");
      expect(rows[2].name).toBe("Vikram Singh");
    });

    it("extracts multi-line contact cards with phone-only leads, website, and address", async () => {
      (pdf as unknown as jest.Mock).mockResolvedValue({
        text: [
          "Biswarup Chatterjee",
          "Software Engineer",
          "Zyoris Labs Inc.",
          "Phone: +91 7980539464",
          "Website: https://zyoris.com",
          "Address: Sector V, Salt Lake, Kolkata 700091",
          "",
          "Aarav Gupta",
          "Managing Director",
          "Apex Ventures",
          "Phone: +91 98200 11223",
          "City: Mumbai",
        ].join("\n"),
      });

      const file = {
        originalname: "contact_cards.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 cards"),
      } as unknown as UploadFileInput;

      const rows = await extractLeadsFromUnstructuredFile(file);

      expect(rows).toHaveLength(2);
      expect(rows[0].name).toBe("Biswarup Chatterjee");
      expect(rows[0].phone).toBe("+91 7980539464");
      expect(rows[0].jobTitle).toBe("Software Engineer");
      expect(rows[0].company).toBe("Zyoris Labs Inc.");
      expect(rows[0].customFields?.website).toBe("https://zyoris.com");
      expect(rows[0].customFields?.address).toContain("Sector V");
      expect(rows[1].name).toBe("Aarav Gupta");
      expect(rows[1].phone).toBe("+91 98200 11223");
    });
  });

  describe("2. Import Progress Error Reporting & Phone-Only Validation (getImportProgress & validateRows)", () => {
    it("includes errorMessage in getImportProgress when an import job fails", async () => {
      const mockDb = {
        leadImportJob: {
          findFirst: jest.fn().mockResolvedValue({
            id: "job_pdf_fail_1",
            organizationId: "org_1",
            status: "FAILED",
            totalRows: 0,
            processedRows: 0,
            successRows: 0,
            failedRows: 0,
            errorCsvPath: null,
            errorMessage:
              "No readable lead records could be retrieved from this PDF. Please ensure the PDF contains contact text or table rows.",
            startedAt: new Date("2026-10-11T06:00:00Z"),
            completedAt: new Date("2026-10-11T06:00:02Z"),
          }),
        },
      } as any;

      const status = await getImportProgress(
        {
          jobId: "job_pdf_fail_1",
          organizationId: "org_1",
          createdById: "user_1",
        },
        mockDb
      );

      expect(status.status).toBe("FAILED");
      expect(status.errorMessage).toContain("No readable lead records could be retrieved from this PDF");
    });

    it("accepts valid phone-only leads when email is null, empty string, or placeholder 'N/A' without validation errors", async () => {
      const rows = [
        { name: "Aarav Sharma", phone: "+919876543210", email: "", company: "Acme Corp" },
        { name: "Priya Patel", phone: "9811122233", email: "N/A", company: "Beta Tech" },
        { name: "Kunal Verma", phone: "+919820011223", email: undefined, company: "Verma Infra" },
      ];

      const normalizedRows = rows.map(normalizeRow);

      const mockPrisma = require("../src/lib/prisma").prisma;
      jest.spyOn(mockPrisma.user, "findMany").mockResolvedValue([{ id: "user_1" }] as any);
      jest.spyOn(mockPrisma.lead, "findMany").mockResolvedValue([] as any);

      const result = await validateRows("org_1", rows, normalizedRows);

      expect(result.failedRows).toHaveLength(0);
      expect(result.validRows).toHaveLength(3);
      expect(result.validRows[0].lead.email).toBeNull();
      expect(result.validRows[0].lead.phone).toBe("+919876543210");
      expect(result.validRows[1].lead.email).toBeNull();
      expect(result.validRows[1].lead.phone).toBe("9811122233");
    });

    it("ensures failImport updates job status to FAILED with errorMessage so jobs are never stuck in PROCESSING", async () => {
      const mockDb = {
        leadImportJob: {
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
          findFirst: jest.fn().mockResolvedValue(null),
        },
      } as any;

      const context = {
        jobId: "job_stuck_check",
        organizationId: "org_test_1",
        createdById: "user_test_1",
      };

      await failImport(
        context,
        new Error("No readable lead records could be retrieved from this PDF. Please ensure the PDF contains contact text or table rows."),
        mockDb
      );

      expect(mockDb.leadImportJob.updateMany).toHaveBeenCalledWith({
        where: {
          id: "job_stuck_check",
          organizationId: "org_test_1",
          status: { in: ["PENDING", "PROCESSING"] },
        },
        data: {
          status: "FAILED",
          completedAt: expect.any(Date),
          errorMessage:
            "No readable lead records could be retrieved from this PDF. Please ensure the PDF contains contact text or table rows.",
        },
      });
    });
  });

  describe("3. WhatsApp AI & Communication Intelligence Fallbacks (Preventing 500/502s)", () => {
    it("returns deterministic conversation summary and reply suggestions when modelRouter fails", async () => {
      jest.spyOn(modelRouter, "routeCompletion").mockResolvedValue({
        success: false,
        data: null,
        rawText: "",
        error: "Groq API key invalid or rate limited",
        metrics: {
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          latencyMs: 10,
          modelUsed: "llama-3.1-8b-instant",
          timestamp: new Date().toISOString(),
        },
      });

      const history =
        "Customer: Can you share the enterprise pricing quote for 50 users?\nAgent: Sure, preparing the quote now.";

      const summary = await whatsAppAiService.generateConversationSummary(
        history,
        "Aarav Sharma"
      );
      expect(summary).not.toBeNull();
      expect(summary?.currentConversationStage).toBe("NEGOTIATION");
      expect(summary?.summary).toContain("Aarav Sharma");

      const suggestions = await whatsAppAiService.generateReplySuggestions(
        history,
        "Can you share the enterprise pricing quote for 50 users?",
        "Lead Name: Aarav Sharma"
      );
      expect(suggestions).not.toBeNull();
      expect(suggestions?.suggestions.length).toBeGreaterThanOrEqual(2);
      expect(suggestions?.metadata?.customerIntent).toBe("PRICE_ENQUIRY");

      const commIntel = await communicationIntelligenceService.aggregateCrossChannelSignals(
        "Name: Aarav Sharma, Status: QUALIFIED",
        "No recent calls",
        history,
        "No recent emails",
        "No recent meetings"
      );
      expect(commIntel).not.toBeNull();
      expect(commIntel?.nextBestAction.recommendedChannel).toBe("WHATSAPP");
      expect(commIntel?.buyingProbability).toBeGreaterThan(0);
    });
  });

  describe("4. Sales Meeting Prep & Intelligence Resilience (Preventing 500s)", () => {
    it("throws 404 NotFound in MeetingPreparationService when meetingId does not exist in Meeting, Lead, or Deal", async () => {
      const prepService = new MeetingPreparationService();
      const mockTx = {
        meeting: { findFirst: jest.fn().mockResolvedValue(null) },
        lead: { findFirst: jest.fn().mockResolvedValue(null) },
        deal: { findFirst: jest.fn().mockResolvedValue(null) },
        capturedActivity: { findMany: jest.fn().mockResolvedValue([]) },
        meetingIntelligence: { findMany: jest.fn().mockResolvedValue([]) },
      };

      await expect(
        prepService.prepareMeeting(
          { organizationId: "org_1", meetingId: "non_existent_meeting_id" },
          mockTx
        )
      ).rejects.toThrow(/not found/i);
    });

    it("returns a valid PENDING intelligence response when a Meeting exists without a MeetingIntelligence row", async () => {
      const transcriptService = new MeetingTranscriptService();
      const mockTx = {
        meetingIntelligence: {
          findFirst: jest.fn().mockResolvedValue(null),
        },
        meeting: {
          findFirst: jest.fn().mockResolvedValue({
            id: "meet_123",
            organizationId: "org_1",
            title: "Q4 Enterprise Discovery",
            dealId: "deal_123",
            transcript: null,
            aiSummary: null,
            createdAt: new Date("2026-10-11T08:00:00Z"),
            updatedAt: new Date("2026-10-11T08:00:00Z"),
          }),
        },
      };

      const intel = await transcriptService.getIntelligenceById(
        "org_1",
        "meet_123",
        mockTx
      );

      expect(intel.meetingId).toBe("meet_123");
      expect(intel.status).toBe("PENDING");
      expect(intel.summary).toContain("Q4 Enterprise Discovery");
    });
  });
});

