/// <reference types="jest" />
import axios, { AxiosError } from "axios";
import * as XLSX from "xlsx";
import { detectFileType } from "../src/services/import/fileTypeDetector";
import { extractLeadsWithGrok } from "../src/services/ai/grokExtraction.service";
import { parseImportFile } from "../src/services/import/csvValidation.service";
import * as aiExtraction from "../src/services/import/aiExtraction.service";
import * as leadImportService from "../src/services/import/leadImport.service";
import { leadsRouter } from "../src/routes/lead";

jest.mock("../src/services/import/leadImport.service", () => ({
  createLeadImport: jest.fn().mockImplementation(async (opts: any) => ({
    jobId: "mock-job-grok-123",
    mode: opts.mode,
  })),
  getLeadImportStatus: jest.fn(),
  getLeadImportErrorFile: jest.fn(),
}));

jest.mock("axios");
const mockedAxios = axios as jest.Mocked<typeof axios>;

describe("Grok AI-Powered Lead Import Suite", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe("1. File-Type Detection & Safe Validation", () => {
    it("detects PDF file format by magic bytes", () => {
      const pdfBuffer = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
      const result = detectFileType(pdfBuffer, "contacts.pdf", "application/pdf");

      expect(result.type).toBe("pdf");
      expect(result.mime).toBe("application/pdf");
      expect(result.isEncrypted).toBe(false);
    });

    it("detects XLSX spreadsheet by ZIP magic bytes and internal structure", () => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([["Name", "Email"], ["Alice", "alice@example.com"]]);
      XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
      const xlsxBuffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

      const result = detectFileType(
        xlsxBuffer,
        "leads.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      );
      expect(result.type).toBe("xlsx");
      expect(result.isEncrypted).toBe(false);
    });

    it("detects XLS legacy spreadsheet by OLE2 compound header", () => {
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([["Name", "Email"], ["Bob", "bob@example.com"]]);
      XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
      const xlsBuffer = XLSX.write(wb, { type: "buffer", bookType: "biff8" });

      const result = detectFileType(xlsBuffer, "leads.xls", "application/vnd.ms-excel");
      expect(result.type).toBe("xls");
    });

    it("detects CSV text by character analysis", () => {
      const csvBuffer = Buffer.from("Full Name,Email Address,Phone\nJohn Doe,john@test.com,9876543210");
      const result = detectFileType(csvBuffer, "leads.csv", "text/csv");
      expect(result.type).toBe("csv");
    });

    it("rejects encrypted/password-protected PDF files with a clear error", () => {
      const encryptedPdf = Buffer.from("%PDF-1.4\n/Encrypt 5 0 R\ntrailer\n<< /Encrypt 5 0 R >>\n%%EOF");
      expect(() => detectFileType(encryptedPdf, "locked.pdf", "application/pdf")).toThrow(
        /encrypted or password-protected/i
      );
    });

    it("rejects encrypted/password-protected ZIP/XLSX files with bit 0 set", () => {
      const encryptedZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x01, 0x00, 0x00, 0x00]);
      expect(() => detectFileType(encryptedZip, "locked.xlsx")).toThrow(
        /encrypted or password-protected/i
      );
    });

    it("rejects empty uploaded files", () => {
      expect(() => detectFileType(Buffer.alloc(0), "empty.csv")).toThrow(/empty/i);
    });

    it("rejects unsupported executable or binary files", () => {
      const exeBuffer = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
      expect(() => detectFileType(exeBuffer, "malware.exe")).toThrow(/unsupported or corrupted/i);
    });
  });

  describe("2. Grok AI (xAI API) Extraction Service", () => {
    const mockFile: Express.Multer.File = {
      fieldname: "file",
      originalname: "contacts.csv",
      encoding: "7bit",
      mimetype: "text/csv",
      buffer: Buffer.from("Name: Dr. Vikram Roy\nEmail: vikram.roy@zyoris.com\nPhone: +91 9876543210\nCompany: Zyoris AI"),
      size: 95,
      destination: "",
      filename: "",
      path: "",
      stream: null as any,
    };

    it("throws a configuration error when XAI_API_KEY is missing", async () => {
      delete process.env.XAI_API_KEY;

      await expect(extractLeadsWithGrok(mockFile, "csv")).rejects.toThrow(
        /xAI Grok API key is not configured/i
      );
    });

    it("successfully calls xAI chat completions endpoint with structured JSON and extracts leads", async () => {
      process.env.XAI_API_KEY = "test-xai-key-secret";
      process.env.XAI_MODEL = "grok-2-latest";

      mockedAxios.post.mockResolvedValueOnce({
        data: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  leads: [
                    {
                      name: "Dr. Vikram Roy",
                      email: "vikram.roy@zyoris.com",
                      phone: "+91 9876543210",
                      company: "Zyoris AI",
                      jobTitle: "Chief Scientist",
                      city: "Bengaluru",
                    },
                  ],
                }),
              },
            },
          ],
        },
      });

      const leads = await extractLeadsWithGrok(mockFile, "csv");

      expect(leads).toHaveLength(1);
      expect(leads[0]).toMatchObject({
        name: "Dr. Vikram Roy",
        email: "vikram.roy@zyoris.com",
        phone: "+91 9876543210",
        company: "Zyoris AI",
        jobTitle: "Chief Scientist",
        city: "Bengaluru",
        source: "Grok AI Import",
      });
      expect(mockedAxios.post).toHaveBeenCalledWith(
        "https://api.x.ai/v1/chat/completions",
        expect.objectContaining({
          model: "grok-2-latest",
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: expect.arrayContaining([
            expect.objectContaining({
              role: "system",
              content: expect.stringContaining("UNTRUSTED USER DATA"),
            }),
            expect.objectContaining({
              role: "user",
              content: expect.stringContaining("<<<DOCUMENT_CONTENT_START>>>"),
            }),
          ]),
        }),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: "Bearer test-xai-key-secret",
          }),
        })
      );
    });

    it("handles rate limiting (429) with retry and eventual success", async () => {
      process.env.XAI_API_KEY = "test-xai-key-secret";

      const rateLimitError = new AxiosError("Rate limited");
      rateLimitError.response = { status: 429, data: { error: "Rate limit exceeded" } } as any;

      const successResponse = {
        data: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  leads: [
                    {
                      name: "Neha Sharma",
                      email: "neha@enterprise.in",
                      phone: "9812345678",
                    },
                  ],
                }),
              },
            },
          ],
        },
      };

      mockedAxios.isAxiosError.mockReturnValue(true);
      mockedAxios.post
        .mockRejectedValueOnce(rateLimitError)
        .mockResolvedValueOnce(successResponse);

      const leads = await extractLeadsWithGrok(mockFile, "csv");
      expect(leads).toHaveLength(1);
      expect(leads[0].name).toBe("Neha Sharma");
      expect(mockedAxios.post).toHaveBeenCalledTimes(2);
    });

    it("rejects immediately without retrying on 401 unauthorized", async () => {
      process.env.XAI_API_KEY = "invalid-key";

      const authError = new AxiosError("Unauthorized");
      authError.response = { status: 401, data: { error: "Invalid API Key" } } as any;

      mockedAxios.isAxiosError.mockReturnValue(true);
      mockedAxios.post.mockRejectedValue(authError);

      await expect(extractLeadsWithGrok(mockFile, "csv")).rejects.toThrow(
        /xAI Grok authentication failed/i
      );
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    });

    it("filters out dummy/sample emails and contacts without phone/email", async () => {
      process.env.XAI_API_KEY = "test-xai-key-secret";

      mockedAxios.post.mockResolvedValueOnce({
        data: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  leads: [
                    { name: "Dummy Lead", email: "user@example.com" },
                    { name: "Incomplete Lead", company: "Ghost Corp" },
                    { name: "Valid Lead", phone: "9876543210", company: "Real Corp" },
                  ],
                }),
              },
            },
          ],
        },
      });

      const leads = await extractLeadsWithGrok(mockFile, "csv");
      expect(leads).toHaveLength(1);
      expect(leads[0].name).toBe("Valid Lead");
    });
  });

  describe("3. Lead Import Modes (Parser, AI, and Automatic)", () => {
    it("Parser mode: extracts standard CSV without calling xAI API or requiring API key", async () => {
      delete process.env.XAI_API_KEY;

      const csvFile: Express.Multer.File = {
        fieldname: "file",
        originalname: "parser_test.csv",
        encoding: "7bit",
        mimetype: "text/csv",
        buffer: Buffer.from("Full Name,Email,Phone,Company\nAarav Kumar,aarav@test.io,+91 98000 11111,Aarav Systems"),
        size: 78,
        destination: "",
        filename: "",
        path: "",
        stream: null as any,
      };

      const result = await parseImportFile(csvFile, { mode: "parser" });

      expect(result.rows).toHaveLength(1);
      expect(result.normalizedRows[0].name).toBe("Aarav Kumar");
      expect(result.normalizedRows[0].email).toBe("aarav@test.io");
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it("AI mode: explicitly runs Grok extraction and fails if XAI_API_KEY is missing", async () => {
      delete process.env.XAI_API_KEY;

      const csvFile: Express.Multer.File = {
        fieldname: "file",
        originalname: "ai_test.csv",
        encoding: "7bit",
        mimetype: "text/csv",
        buffer: Buffer.from("Some freeform text with Dr. John Smith, john@hospital.org"),
        size: 55,
        destination: "",
        filename: "",
        path: "",
        stream: null as any,
      };

      await expect(parseImportFile(csvFile, { mode: "ai" })).rejects.toThrow(
        /xAI Grok API key is not configured/i
      );
    });

    it("Automatic mode: uses parser directly when parser succeeds with valid leads", async () => {
      process.env.XAI_API_KEY = "test-xai-key-secret";

      const csvFile: Express.Multer.File = {
        fieldname: "file",
        originalname: "auto_mode_success.csv",
        encoding: "7bit",
        mimetype: "text/csv",
        buffer: Buffer.from("Name,Email,Company\nPriya Sen,priya@sen.com,Sen Logistics"),
        size: 47,
        destination: "",
        filename: "",
        path: "",
        stream: null as any,
      };

      const result = await parseImportFile(csvFile, { mode: "auto" });

      expect(result.rows).toHaveLength(1);
      expect(result.normalizedRows[0].name).toBe("Priya Sen");
      expect(mockedAxios.post).not.toHaveBeenCalled();
    });

    it("Automatic mode: falls back to Grok AI when parser produces 0 usable leads", async () => {
      process.env.XAI_API_KEY = "test-xai-key-secret";

      const unstructuredDoc: Express.Multer.File = {
        fieldname: "file",
        originalname: "unstructured.txt",
        encoding: "7bit",
        mimetype: "text/plain",
        buffer: Buffer.from("This text has no standard table headers at all."),
        size: 48,
        destination: "",
        filename: "",
        path: "",
        stream: null as any,
      };
      jest.spyOn(aiExtraction, "extractLeadsFromUnstructuredFile").mockResolvedValueOnce([]);

      mockedAxios.post.mockResolvedValueOnce({
        data: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  leads: [
                    {
                      name: "Arjun Rao",
                      email: "arjun.rao@techcorp.in",
                      phone: "9822001122",
                      jobTitle: "VP",
                      company: "TechCorp",
                    },
                  ],
                }),
              },
            },
          ],
        },
      });

      const result = await parseImportFile(unstructuredDoc, { mode: "auto" });

      expect(result.rows).toHaveLength(1);
      expect(result.normalizedRows[0].name).toBe("Arjun Rao");
      expect(result.normalizedRows[0].email).toBe("arjun.rao@techcorp.in");
      expect(mockedAxios.post).toHaveBeenCalledTimes(1);
    });

    it("Automatic mode: provides a clear error when both parser and Grok AI fail", async () => {
      process.env.XAI_API_KEY = "test-xai-key-secret";

      const emptyDoc: Express.Multer.File = {
        fieldname: "file",
        originalname: "empty_contacts.txt",
        encoding: "7bit",
        mimetype: "text/plain",
        buffer: Buffer.from("General notes about office renovation with no contacts."),
        size: 55,
        destination: "",
        filename: "",
        path: "",
        stream: null as any,
      };

      jest.spyOn(aiExtraction, "extractLeadsFromUnstructuredFile").mockResolvedValueOnce([]);

      mockedAxios.post.mockResolvedValueOnce({
        data: {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  leads: [],
                }),
              },
            },
          ],
        },
      });

      await expect(parseImportFile(emptyDoc, { mode: "auto" })).rejects.toThrow(
        /Both parser and Grok AI extraction were unable to retrieve valid lead records/i
      );
    });
  });

  describe("4. HTTP API Mode Selector & Validation", () => {
    let importHandler: any;

    beforeAll(() => {
      const importRoute = (leadsRouter as any).stack.find(
        (layer: any) => layer.route && layer.route.path === "/import"
      );
      if (!importRoute) {
        throw new Error("Could not find POST /import route in leadsRouter");
      }
      importHandler = importRoute.route.stack[importRoute.route.stack.length - 1].handle;
    });

    function createMockRes() {
      const res: any = {
        statusCode: 200,
        body: null,
        status(code: number) {
          this.statusCode = code;
          return this;
        },
        json(payload: any) {
          this.body = payload;
          return this;
        },
      };
      return res;
    }

    it("accepts mode 'parser' and starts lead import job with mode in response", async () => {
      const req: any = {
        user: { userId: "user_test", organizationId: "org_test", role: "ADMIN" },
        file: { originalname: "leads.csv", buffer: Buffer.from("Name,Email\nTest,test@test.com") },
        body: { mode: "parser" },
      };
      const res = createMockRes();
      const next = jest.fn();

      await importHandler(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(202);
      expect(res.body.success).toBe(true);
      expect(res.body.jobId).toBe("mock-job-grok-123");
      expect(res.body.mode).toBe("parser");
    });

    it("accepts mode 'ai' and starts lead import job with mode in response", async () => {
      const req: any = {
        user: { userId: "user_test", organizationId: "org_test", role: "ADMIN" },
        file: { originalname: "leads.csv", buffer: Buffer.from("Name,Email\nTest,test@test.com") },
        body: { mode: "ai" },
      };
      const res = createMockRes();
      const next = jest.fn();

      await importHandler(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(202);
      expect(res.body.mode).toBe("ai");
      expect(leadImportService.createLeadImport).toHaveBeenCalledWith(
        expect.objectContaining({ mode: "ai" })
      );
    });

    it("accepts mode 'auto' and 'automatic' and normalizes to 'auto'", async () => {
      const req: any = {
        user: { userId: "user_test", organizationId: "org_test", role: "ADMIN" },
        file: { originalname: "leads.csv", buffer: Buffer.from("Name,Email\nTest,test@test.com") },
        body: { mode: "automatic" },
      };
      const res = createMockRes();
      const next = jest.fn();

      await importHandler(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(202);
      expect(res.body.mode).toBe("auto");
      expect(leadImportService.createLeadImport).toHaveBeenCalledWith(
        expect.objectContaining({ mode: "auto" })
      );
    });

    it("rejects invalid import mode with 400 Bad Request", async () => {
      const req: any = {
        user: { userId: "user_test", organizationId: "org_test", role: "ADMIN" },
        file: { originalname: "leads.csv", buffer: Buffer.from("Name,Email\nTest,test@test.com") },
        body: { mode: "unsupported_magic_mode" },
      };
      const res = createMockRes();
      const next = jest.fn();

      await importHandler(req, res, next);

      expect(next).toHaveBeenCalledTimes(1);
      const error = next.mock.calls[0][0];
      expect(error.statusCode).toBe(400);
      expect(error.message).toContain("Supported modes are 'parser', 'ai', 'auto'");
    });

    it("falls back to LEAD_IMPORT_MODE env variable or 'parser' if mode is omitted", async () => {
      process.env.LEAD_IMPORT_MODE = "auto";
      const req: any = {
        user: { userId: "user_test", organizationId: "org_test", role: "ADMIN" },
        file: { originalname: "leads.csv", buffer: Buffer.from("Name,Email\nTest,test@test.com") },
        body: {},
      };
      const res = createMockRes();
      const next = jest.fn();

      await importHandler(req, res, next);

      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(202);
      expect(res.body.mode).toBe("auto");
    });
  });
});

