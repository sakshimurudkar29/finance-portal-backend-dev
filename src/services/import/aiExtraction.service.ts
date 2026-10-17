const pdf = require("pdf-parse");
import mammoth from "mammoth";
import { LeadCSVRow } from "../../utils/readCsv";
import {
  HEADER_ALIASES,
  cleanHeaderString,
  resolveHeaderToField,
} from "../../config/leadImportSchema";
import { modelRouter } from "../ai/core/modelRouter";
import { AppError } from "../../shared/error";

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

const PHONE_REGEX =
  /(?:\+?\d{1,3}[-.\s]?)?(?:\(\d{2,5}\)[-.\s]?|\d{2,5}[-.\s])?\d{3,5}[-.\s]?\d{4,6}\b|\b0?[6-9]\d{9}\b|\b[6-9]\d{4}[\s-]\d{5}\b/;

const PAGE_ARTIFACT_REGEX =
  /^(?:page\s+\d+(?:\s+of\s+\d+)?|\d+\s*\/\s*\d+|confidential|generated\s+on\b.*)$/i;

const CANONICAL_LEAD_FIELDS = new Set<string>([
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
  "note",
  "notes",
]);

function isLikelyPhone(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(trimmed)) return false;
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15;
}

function extractPhoneFromText(text: string): string | null {
  const withoutEmails = text.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    " "
  );
  const matches = withoutEmails.match(new RegExp(PHONE_REGEX.source, "g"));
  if (!matches) return null;
  for (const m of matches) {
    if (isLikelyPhone(m)) {
      return m.trim();
    }
  }
  return null;
}

function deriveNameFromEmail(email: string): string {
  const local = email.split("@")[0] || "";
  const cleaned = local
    .replace(/[0-9]+/g, " ")
    .replace(/[._+-]+/g, " ")
    .trim();
  if (!cleaned) return "Unknown Lead";
  return cleaned
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

function buildLeadRowFromMap(
  rawMap: Record<string, string>,
  defaultSource: string
): LeadCSVRow | null {
  const rowData: Record<string, string> = {};
  const customFields: Record<string, string> = {};

  for (const [rawKey, rawVal] of Object.entries(rawMap)) {
    const val = (rawVal ?? "").trim();
    if (!val) continue;
    const cleanedKey = cleanHeaderString(rawKey);
    const canonical = HEADER_ALIASES[cleanedKey] ?? resolveHeaderToField(rawKey);
    if (CANONICAL_LEAD_FIELDS.has(canonical)) {
      if (!rowData[canonical]) {
        rowData[canonical] = val;
      }
    } else if (rawKey !== "customFields") {
      customFields[rawKey.trim()] = val;
    }
  }

  let email = rowData.email || "";
  let phone = rowData.phone || "";

  if (email && !EMAIL_REGEX.test(email)) {
    const extracted = email.match(EMAIL_REGEX);
    email = extracted ? extracted[0] : "";
  }
  if (phone) {
    const extractedPhone = extractPhoneFromText(phone);
    if (extractedPhone) {
      phone = extractedPhone;
    }
  }

  let name = (rowData.name || "").trim();
  if (!name && email) {
    name = deriveNameFromEmail(email);
  }
  if (!name && (phone || rowData.company)) {
    name = rowData.company ? `${rowData.company} Contact` : "Unknown Lead";
  }

  if (!name && !email && !phone) {
    return null;
  }

  if (!email && !phone && !rowData.company) {
    return null;
  }

  const leadRow: LeadCSVRow = {
    name: name || "Unknown Lead",
    email: email || undefined,
    phone: phone || undefined,
    company: rowData.company || undefined,
    industry: rowData.industry || undefined,
    companySize: rowData.companySize || undefined,
    jobTitle: rowData.jobTitle || undefined,
    city: rowData.city || undefined,
    state: rowData.state || undefined,
    country: rowData.country || undefined,
    language: rowData.language || undefined,
    pinCode: rowData.pinCode || undefined,
    territory: rowData.territory || undefined,
    product: rowData.product || undefined,
    budget: rowData.budget || undefined,
    source: rowData.source || defaultSource,
    status: rowData.status || "NEW",
    assignedToId: rowData.assignedToId || undefined,
    externalId: rowData.externalId || undefined,
    tags: rowData.tags || undefined,
    note: rowData.note ?? rowData.notes ?? undefined,
    notes: rowData.notes ?? rowData.note ?? undefined,
    customFields: Object.keys(customFields).length > 0 ? customFields : {},
  };

  return leadRow;
}

function splitTableLine(line: string, delimiter: string | RegExp): string[] {
  return line
    .split(delimiter)
    .map((cell) => cell.trim())
    .filter((cell, idx, arr) => {
      // Remove empty leading/trailing cells from pipe-delimited tables like | Name | Email |
      if ((idx === 0 || idx === arr.length - 1) && cell === "" && String(delimiter).includes("|")) {
        return false;
      }
      return true;
    });
}

/**
 * Strategy 1: Horizontal table rows with header line (pipe, tab, comma, semicolon, or 2+ spaces).
 */
function parseDelimitedTableRows(
  lines: string[],
  defaultSource: string
): LeadCSVRow[] {
  const candidateDelimiters: Array<{ name: string; splitter: string | RegExp }> = [
    { name: "tab", splitter: "\t" },
    { name: "pipe", splitter: "|" },
    { name: "semicolon", splitter: ";" },
    { name: "comma", splitter: "," },
    { name: "multispace", splitter: /\s{2,}/ },
  ];

  for (let i = 0; i < Math.min(lines.length, 30); i++) {
    const line = lines[i];
    if (!line || PAGE_ARTIFACT_REGEX.test(line)) continue;

    for (const { splitter } of candidateDelimiters) {
      const cells = splitTableLine(line, splitter);
      if (cells.length < 2 || cells.length > 25) continue;

      const canonicalHeaders = cells.map((c) => HEADER_ALIASES[cleanHeaderString(c)] ?? "");
      const matchedCount = canonicalHeaders.filter(Boolean).length;
      const hasIdentityCol = canonicalHeaders.some((h) =>
        ["name", "email", "phone"].includes(h)
      );

      if (matchedCount >= 2 && hasIdentityCol && matchedCount / cells.length >= 0.5) {
        const results: LeadCSVRow[] = [];

        for (let r = i + 1; r < lines.length; r++) {
          const rowLine = lines[r];
          if (!rowLine || PAGE_ARTIFACT_REGEX.test(rowLine)) continue;

          const rowCells = splitTableLine(rowLine, splitter);
          if (rowCells.length < 2) continue;

          // Skip repeated header row
          const repeatedHeaderMatches = rowCells.filter(
            (c) => Boolean(HEADER_ALIASES[cleanHeaderString(c)])
          ).length;
          if (
            repeatedHeaderMatches === matchedCount &&
            rowCells.every((c) => Boolean(HEADER_ALIASES[cleanHeaderString(c)]))
          ) {
            continue;
          }

          const rawMap: Record<string, string> = {};
          for (let c = 0; c < Math.min(cells.length, rowCells.length); c++) {
            rawMap[cells[c]] = rowCells[c];
          }

          const built = buildLeadRowFromMap(rawMap, defaultSource);
          if (built) {
            results.push(built);
            if (results.length >= 1000) return results;
          }
        }

        if (results.length > 0) {
          return results;
        }
      }
    }
  }

  return [];
}

/**
 * Strategy 2: Stacked cell table parsing for PDFs where pdf-parse outputs one cell per line.
 */
function parseStackedCellTable(
  lines: string[],
  defaultSource: string
): LeadCSVRow[] {
  const nonEmptyLines = lines
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !PAGE_ARTIFACT_REGEX.test(l));

  for (let start = 0; start < Math.min(nonEmptyLines.length, 25); start++) {
    const headerRaw: string[] = [];
    const headerCanonical: string[] = [];
    const seenCanonical = new Set<string>();

    let idx = start;
    while (idx < nonEmptyLines.length && headerRaw.length < 15) {
      const candidate = nonEmptyLines[idx];
      if (candidate.length > 40 || EMAIL_REGEX.test(candidate)) break;
      const cleaned = cleanHeaderString(candidate);
      const canonical = HEADER_ALIASES[cleaned];
      if (!canonical || seenCanonical.has(canonical)) break;

      headerRaw.push(candidate);
      headerCanonical.push(canonical);
      seenCanonical.add(canonical);
      idx++;
    }

    const hasIdentityHeader =
      seenCanonical.has("name") &&
      (seenCanonical.has("email") ||
        seenCanonical.has("phone") ||
        seenCanonical.has("company"));

    if (headerCanonical.length >= 2 && hasIdentityHeader) {
      const colCount = headerCanonical.length;
      const results: LeadCSVRow[] = [];
      let cursor = idx;

      while (cursor + colCount <= nonEmptyLines.length) {
        const slice = nonEmptyLines.slice(cursor, cursor + colCount);

        // Check if this slice is a repeated header block on a new page
        const isRepeatedHeader = slice.every(
          (val, cIdx) =>
            HEADER_ALIASES[cleanHeaderString(val)] === headerCanonical[cIdx]
        );
        if (isRepeatedHeader) {
          cursor += colCount;
          continue;
        }

        const rawMap: Record<string, string> = {};
        for (let c = 0; c < colCount; c++) {
          rawMap[headerRaw[c]] = slice[c];
        }

        const built = buildLeadRowFromMap(rawMap, defaultSource);
        if (built) {
          results.push(built);
          cursor += colCount;
          if (results.length >= 1000) break;
        } else {
          cursor++;
        }
      }

      if (results.length > 0) {
        return results;
      }
    }
  }

  return [];
}

/**
 * Strategy 3: Key-value block or labeled line parsing ("Name: Rahul\nPhone: 9876543210" or "Name = Rahul Phone = 9876543210").
 */
function parseKeyValueRecords(
  extractedText: string,
  defaultSource: string
): LeadCSVRow[] {
  const results: LeadCSVRow[] = [];
  const sepRegex = /[:=]/g;

  const lines = extractedText.split(/\r?\n/);
  let currentRecord: Record<string, string> = {};
  let currentCanonicalKeys = new Set<string>();

  const flushCurrent = () => {
    if (Object.keys(currentRecord).length > 0) {
      const built = buildLeadRowFromMap(currentRecord, defaultSource);
      if (built) {
        results.push(built);
      }
      currentRecord = {};
      currentCanonicalKeys = new Set<string>();
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushCurrent();
      continue;
    }
    if (PAGE_ARTIFACT_REGEX.test(line)) continue;

    sepRegex.lastIndex = 0;
    let sepMatch: RegExpExecArray | null;
    const keyHits: Array<{
      keyStart: number;
      valueStart: number;
      canonical: string;
    }> = [];

    while ((sepMatch = sepRegex.exec(line)) !== null) {
      const sepIdx = sepMatch.index;
      const minStart =
        keyHits.length > 0 ? keyHits[keyHits.length - 1].valueStart : 0;
      const prefix = line.slice(minStart, sepIdx);

      // Match up to 2 words immediately preceding ':' or '='
      const twoWordMatch = prefix.match(
        /([a-zA-Z][a-zA-Z0-9_./-]*\s+[a-zA-Z][a-zA-Z0-9_./-]*)\s*$/
      );
      const oneWordMatch = prefix.match(/([a-zA-Z][a-zA-Z0-9_./-]*)\s*$/);

      let matchedKey: string | null = null;
      let canonical: string | undefined;
      let relativeStart = -1;

      if (twoWordMatch && twoWordMatch.index !== undefined) {
        const candidate = twoWordMatch[1];
        const can = HEADER_ALIASES[cleanHeaderString(candidate)];
        if (can) {
          matchedKey = candidate;
          canonical = can;
          relativeStart = twoWordMatch.index;
        }
      }

      if (!canonical && oneWordMatch && oneWordMatch.index !== undefined) {
        const candidate = oneWordMatch[1];
        const can = HEADER_ALIASES[cleanHeaderString(candidate)];
        if (can) {
          matchedKey = candidate;
          canonical = can;
          relativeStart = oneWordMatch.index;
        }
      }

      if (matchedKey && canonical && relativeStart >= 0) {
        keyHits.push({
          keyStart: minStart + relativeStart,
          valueStart: sepIdx + 1,
          canonical,
        });
      }
    }

    if (keyHits.length === 0) continue;

    const linePairs: Array<{ canonical: string; value: string }> = [];
    for (let k = 0; k < keyHits.length; k++) {
      const valEnd = k + 1 < keyHits.length ? keyHits[k + 1].keyStart : line.length;
      const rawVal = line
        .slice(keyHits[k].valueStart, valEnd)
        .trim()
        .replace(/^[,;|]+|[,;|]+$/g, "")
        .trim();
      if (rawVal) {
        linePairs.push({ canonical: keyHits[k].canonical, value: rawVal });
      }
    }

    if (linePairs.length === 0) continue;

    // If this line starts a new record (e.g., repeats 'name', 'email', or 'phone' already present)
    const startsNewRecord = linePairs.some(
      (p) =>
        ["name", "email", "phone"].includes(p.canonical) &&
        currentCanonicalKeys.has(p.canonical)
    );
    if (startsNewRecord) {
      flushCurrent();
    }

    for (const p of linePairs) {
      currentRecord[p.canonical] = p.value;
      currentCanonicalKeys.add(p.canonical);
    }

    // If a single line already contained multiple key-value pairs including name + (phone or email), flush if next line is independent
    if (linePairs.length >= 2 && currentCanonicalKeys.has("name") && (currentCanonicalKeys.has("phone") || currentCanonicalKeys.has("email"))) {
      flushCurrent();
    }

    if (results.length >= 1000) break;
  }

  flushCurrent();
  return results;
}

/**
 * Strategy 4: Contact line heuristic parser supporting rows with Email OR Phone (or both).
 */
function parseContactLinesHeuristic(
  lines: string[],
  defaultSource: string
): LeadCSVRow[] {
  const parsedLeads: LeadCSVRow[] = [];
  const consumedLines = new Set<number>();

  for (let i = 0; i < lines.length; i++) {
    if (consumedLines.has(i)) continue;
    const rawLine = lines[i].trim();
    if (!rawLine || PAGE_ARTIFACT_REGEX.test(rawLine)) continue;

    // Skip pure header lines
    const words = rawLine.split(/[\s|,;\t]+/).filter(Boolean);
    if (
      words.length >= 2 &&
      words.every((w) => Boolean(HEADER_ALIASES[cleanHeaderString(w)]))
    ) {
      continue;
    }

    const emailMatch = rawLine.match(EMAIL_REGEX);
    const phoneMatch = extractPhoneFromText(rawLine);

    if (!emailMatch && !phoneMatch) continue;

    const email = emailMatch ? emailMatch[0] : "";
    let phone = phoneMatch || "";

    let remainder = rawLine;
    if (email) remainder = remainder.replace(email, " ");
    if (phone) remainder = remainder.replace(phone, " ");

    // Clean separators and strip inline labels like "Name:" or "Company:"
    const segments = remainder
      .split(/[|\t,;]+|\s{2,}/)
      .map((s) =>
        s
          .replace(/^(?:name|full\s*name|company|organization|firm|contact|lead)\s*[:=-]\s*/i, "")
          .replace(/^[-–—•*\d.)]+\s*/, "")
          .trim()
      )
      .filter((s) => s.length > 0 && !HEADER_ALIASES[cleanHeaderString(s)]);

    let name = "";
    let company = "";
    let city = "";

    if (segments.length >= 2) {
      name = segments[0];
      company = segments[1];
      if (segments.length >= 3) {
        city = segments[2];
      }
    } else if (segments.length === 1) {
      const tokens = segments[0].split(/\s+/).filter(Boolean);
      if (tokens.length <= 2) {
        name = tokens.join(" ");
      } else {
        name = tokens.slice(0, 2).join(" ");
        company = tokens.slice(2).join(" ");
      }
    } else {
      // Multi-line contact card (e.g., pdf-parse put Name on i-1, Email on i, Phone on i+1, Company on i+2)
      if (i > 0 && !consumedLines.has(i - 1)) {
        const prevLine = lines[i - 1].trim();
        if (
          prevLine &&
          !EMAIL_REGEX.test(prevLine) &&
          !extractPhoneFromText(prevLine) &&
          !HEADER_ALIASES[cleanHeaderString(prevLine)] &&
          !PAGE_ARTIFACT_REGEX.test(prevLine) &&
          prevLine.length < 60
        ) {
          name = prevLine;
          consumedLines.add(i - 1);
        }
      }

      if (i + 1 < lines.length) {
        const nextLine = lines[i + 1].trim();
        if (
          nextLine &&
          !EMAIL_REGEX.test(nextLine) &&
          !HEADER_ALIASES[cleanHeaderString(nextLine)] &&
          !PAGE_ARTIFACT_REGEX.test(nextLine) &&
          nextLine.length < 60
        ) {
          const nextPhone = extractPhoneFromText(nextLine);
          if (nextPhone && !phone) {
            phone = nextPhone;
            consumedLines.add(i + 1);
            if (i + 2 < lines.length) {
              const lineAfter = lines[i + 2].trim();
              if (
                lineAfter &&
                !EMAIL_REGEX.test(lineAfter) &&
                !extractPhoneFromText(lineAfter) &&
                !HEADER_ALIASES[cleanHeaderString(lineAfter)] &&
                lineAfter.length < 60
              ) {
                company = lineAfter;
                consumedLines.add(i + 2);
              }
            }
          } else if (!nextPhone) {
            company = nextLine;
            consumedLines.add(i + 1);
          }
        }
      }
    }

    if (!name && email) {
      name = deriveNameFromEmail(email);
    }

    // Require a plausible name (or email) so random numbers in prose aren't imported as leads
    const hasPlausibleName =
      Boolean(name) && /[a-zA-Z]{2,}/.test(name) && name.length <= 80;
    if (!email && !hasPlausibleName) {
      continue;
    }

    consumedLines.add(i);
    parsedLeads.push({
      name: name || "Unknown Lead",
      email: email || undefined,
      phone: phone || undefined,
      company: company || undefined,
      city: city || undefined,
      status: "NEW",
      source: defaultSource,
    });

    if (parsedLeads.length >= 1000) break;
  }

  return parsedLeads;
}

/**
 * Strategy 5: AI fallback via modelRouter when heuristic extraction finds 0 leads.
 */
async function extractLeadsWithAiFallback(
  extractedText: string,
  defaultSource: string
): Promise<LeadCSVRow[]> {
  try {
    const truncated = extractedText.slice(0, 12000);
    const response = await modelRouter.routeCompletion<any>({
      tier: "FAST",
      jsonFormat: true,
      maxTokens: 2048,
      temperature: 0.1,
      systemPrompt:
        'You extract CRM lead contact records from document text. Return strictly valid JSON with shape: {"leads": [{"name": string, "email"?: string, "phone"?: string, "company"?: string, "jobTitle"?: string, "city"?: string, "state"?: string, "country"?: string, "industry"?: string, "notes"?: string}]}. Include only real contact/lead records that have a name and at least an email, phone, or company.',
      userPrompt: `Extract all lead records from the following document text:\n\n${truncated}`,
    });

    if (!response?.success || !response.data) return [];
    const parsed = response.data;
    const items = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.leads)
      ? parsed.leads
      : [];

    const results: LeadCSVRow[] = [];
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const rawMap: Record<string, string> = {};
      for (const [k, v] of Object.entries(item)) {
        if (v !== null && v !== undefined && String(v).trim() !== "") {
          rawMap[k] = String(v).trim();
        }
      }
      const built = buildLeadRowFromMap(rawMap, defaultSource);
      if (built) results.push(built);
    }
    return results;
  } catch {
    return [];
  }
}

export async function extractLeadsFromUnstructuredFile(
  file: Express.Multer.File
): Promise<LeadCSVRow[]> {
  const extension = file.originalname.split(".").pop()?.toLowerCase() || "";
  const mime = (file.mimetype || "").toLowerCase();

  let extractedText = "";

  try {
    if (extension === "pdf" || mime === "application/pdf") {
      const data = await pdf(file.buffer);
      extractedText = data?.text ?? "";
    } else if (
      extension === "docx" ||
      mime ===
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ) {
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      extractedText = result?.value ?? "";
    } else if (extension === "ppt" || extension === "pptx") {
      const officeParser = require("officeparser");
      extractedText = await officeParser.parseOfficeAsync(file.buffer);
    } else if (["png", "jpg", "jpeg"].includes(extension) || mime.startsWith("image/")) {
      const Tesseract = require("tesseract.js");
      const result = await Tesseract.recognize(file.buffer, "eng");
      extractedText = result?.data?.text ?? "";
    } else if (extension === "txt" || mime === "text/plain") {
      extractedText = file.buffer.toString("utf-8");
    } else {
      throw AppError.badRequest("Unsupported file type for AI extraction.");
    }
  } catch (error: any) {
    if (error instanceof AppError) {
      throw error;
    }
    throw AppError.badRequest(
      "Failed to extract text from the document. " + (error?.message || "")
    );
  }

  if (!extractedText || extractedText.trim() === "") {
    if (extension === "pdf" || mime === "application/pdf") {
      throw AppError.badRequest(
        "No readable text could be extracted from this PDF. It appears to be a scanned or image-only PDF without selectable text. Please upload a text-based PDF, CSV, or Excel file."
      );
    }
    throw AppError.badRequest("No text could be extracted from the document.");
  }

  const defaultSource =
    extension === "pdf"
      ? "PDF Import"
      : extension === "docx"
      ? "Word Import"
      : "Document Import";

  // Normalize glued phone boundaries often produced by pdf-parse when table cells touch
  const normalizedText = extractedText.replace(
    /(?<=[a-zA-Z])(?=\+?\d[\d\s()-]{8,}\d)/g,
    "  "
  );

  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Strategy 1: Delimited or multi-space table rows with headers
  const delimitedLeads = parseDelimitedTableRows(lines, defaultSource);
  if (delimitedLeads.length > 0) {
    return delimitedLeads;
  }

  // Strategy 2: Stacked cell table (one cell per line after a header block)
  const stackedLeads = parseStackedCellTable(lines, defaultSource);
  if (stackedLeads.length > 0) {
    return stackedLeads;
  }

  // Strategy 3: Key-value labeled blocks/lines
  const kvLeads = parseKeyValueRecords(normalizedText, defaultSource);
  if (kvLeads.length > 0) {
    return kvLeads;
  }

  // Strategy 4: Contact line heuristic parser (email OR phone)
  const heuristicLeads = parseContactLinesHeuristic(lines, defaultSource);
  if (heuristicLeads.length > 0) {
    return heuristicLeads;
  }

  // Strategy 5: AI modelRouter fallback for unstructured prose
  const aiLeads = await extractLeadsWithAiFallback(normalizedText, defaultSource);
  if (aiLeads.length > 0) {
    return aiLeads;
  }

  throw AppError.badRequest(
    "Could not automatically identify any valid leads (missing emails or phone numbers in the document)."
  );
}
