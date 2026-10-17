/// <reference types="jest" />
/// <reference types="multer" />
const pdf = require("pdf-parse");
import { extractLeadsFromUnstructuredFile } from "../src/services/import/aiExtraction.service";
import { parseImportFile } from "../src/services/import/csvValidation.service";
import { getImportProgress } from "../src/services/import/progress.service";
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
        text: "   \n  ",
      });

      const file = {
        originalname: "scanned_image.pdf",
        mimetype: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 scanned"),
      } as unknown as UploadFileInput;

      await expect(extractLeadsFromUnstructuredFile(file)).rejects.toThrow(
        /No readable text could be extracted from this PDF/i
      );
    });
  });

  describe("2. Import Progress Error Reporting (getImportProgress)", () => {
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
              "No readable text could be extracted from this PDF. It appears to be a scanned or image-only PDF.",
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
      expect(status.errorMessage).toContain("No readable text could be extracted from this PDF");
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

