import fs from "fs";
import path from "path";
import { extractLeadsFromUnstructuredFile } from "../src/services/import/aiExtraction.service";
import { parseImportFile, validateRows } from "../src/services/import/csvValidation.service";
import { normalizeRow } from "../src/utils/leadImportHelper";
import { createLeadSchema } from "../src/validators/lead.validator";

const FIXTURE_PATH =
  "C:/Users/user/.gemini/antigravity/brain/68c691a7-9ae4-4ede-9380-55d1806f91fd/.user_uploaded/media_1792395162708_34be4119.pdf";

describe("Real 10-Page data10.pdf Lead Import Regression Test", () => {
  let fileBuffer: Buffer;

  beforeAll(() => {
    if (fs.existsSync(FIXTURE_PATH)) {
      fileBuffer = fs.readFileSync(FIXTURE_PATH);
    } else {
      console.warn(`Fixture not found at ${FIXTURE_PATH}`);
    }
  });

  it("successfully extracts and normalizes structured leads from real 10-page data10.pdf", async () => {
    if (!fileBuffer) {
      console.warn("Skipping real document test: fixture file unavailable");
      return;
    }

    const mockMulterFile = {
      fieldname: "file",
      originalname: "data10.pdf",
      encoding: "7bit",
      mimetype: "application/pdf",
      buffer: fileBuffer,
      size: fileBuffer.length,
    } as Express.Multer.File;

    // 1. Direct extraction test
    const extractedRows = await extractLeadsFromUnstructuredFile(mockMulterFile);

    expect(extractedRows.length).toBeGreaterThan(100);

    // Verify diagnostic counts and attributes
    const withEmail = extractedRows.filter((r) => Boolean(r.email));
    const withPhone = extractedRows.filter((r) => Boolean(r.phone));
    const withCompany = extractedRows.filter((r) => Boolean(r.company));
    const withName = extractedRows.filter((r) => Boolean(r.name && r.name !== "Unknown Lead"));

    expect(withEmail.length).toBeGreaterThan(100);
    expect(withPhone.length).toBeGreaterThan(100);
    expect(withCompany.length).toBeGreaterThan(80);
    expect(withName.length).toBe(extractedRows.length);

    // 2. parseImportFile pipeline test
    const parsed = await parseImportFile(mockMulterFile);

    expect(parsed.rows.length).toBe(extractedRows.length);
    expect(parsed.normalizedRows.length).toBe(extractedRows.length);

    // 3. Schema validation test
    let validCount = 0;
    for (const row of parsed.normalizedRows) {
      const result = createLeadSchema.safeParse({
        name: row.name,
        email: row.email,
        phone: row.phone,
        company: row.company,
        jobTitle: row.jobTitle,
        status: row.status,
        source: row.source,
        customFields: row.customFields,
      });

      if (result.success) {
        validCount++;
      }
    }

    // Almost all reconstructed rows must be completely valid
    expect(validCount).toBeGreaterThan(120);

    // 4. Verify presence of leads from both Layout A and Layout B
    const layoutALead = extractedRows.find(
      (r) =>
        r.email?.includes("fastenerworld") ||
        r.email?.includes("industriesranjana") ||
        r.name?.includes("Vikash") ||
        r.name?.includes("Abhinav")
    );
    expect(layoutALead).toBeDefined();

    const layoutBLead = extractedRows.find(
      (r) =>
        r.email?.includes("tufropes") ||
        r.email?.includes("bestgroup") ||
        r.name?.includes("Jain") ||
        r.company?.includes("Madhusudan")
    );
    expect(layoutBLead).toBeDefined();
  });
});

