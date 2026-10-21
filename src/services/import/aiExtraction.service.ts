import mammoth from "mammoth";
import { LeadCSVRow } from "../../utils/readCsv";

export interface ExtractedPdfResult {
  text: string;
  pages: Array<{ text: string; num?: number }>;
}

/**
 * Universal PDF text extractor supporting both pdf-parse v2 class API (PDFParse)
 * and legacy v1 function API (pdf(buffer)).
 */
export async function extractPdfText(buffer: Buffer): Promise<ExtractedPdfResult> {
  const pdfModule = require("pdf-parse");

  // 1. pdf-parse v2 class API: new PDFParse(new Uint8Array(buffer))
  if (pdfModule?.PDFParse) {
    const parser = new pdfModule.PDFParse(new Uint8Array(buffer));
    await parser.load();
    const result = await parser.getText();
    const text = typeof result === "string" ? result : (result?.text ?? "");
    const pages = Array.isArray(result?.pages) ? result.pages : [{ text, num: 1 }];
    return { text, pages };
  }

  // 2. Legacy pdf-parse function API: pdf(buffer, options)
  const fn =
    typeof pdfModule === "function"
      ? pdfModule
      : typeof pdfModule?.default === "function"
      ? pdfModule.default
      : null;

  if (fn) {
    const pages: Array<{ text: string; num: number }> = [];
    const pagerender = (pageData: any) => {
      const renderOptions = {
        normalizeWhitespace: false,
        disableCombineTextItems: false,
      };
      return pageData.getTextContent(renderOptions).then((textContent: any) => {
        let lastY: any;
        let pageStr = "";
        for (const item of textContent.items) {
          if (lastY === undefined) {
            pageStr += item.str;
          } else if (Math.abs(lastY - item.transform[5]) < 2) {
            pageStr += " " + item.str;
          } else {
            pageStr += "\n" + item.str;
          }
          lastY = item.transform[5];
        }
        pages.push({ text: pageStr, num: (pageData.pageIndex ?? pages.length) + 1 });
        return pageStr;
      });
    };

    try {
      const data = await fn(buffer, { pagerender });
      const text =
        data?.text ??
        (pages.length > 0 ? pages.map((p) => p.text).join("\n\n") : "");
      return {
        text,
        pages: pages.length > 0 ? pages : [{ text, num: 1 }],
      };
    } catch {
      // Fallback without pagerender if pagerender fails or is unsupported
      const data = await fn(buffer);
      const text = data?.text ?? "";
      return { text, pages: [{ text, num: 1 }] };
    }
  }

  throw new Error("Compatible PDF parser could not be initialized");
}
import {
  HEADER_ALIASES,
  cleanHeaderString,
  resolveHeaderToField,
} from "../../config/leadImportSchema";
import { modelRouter } from "../ai/core/modelRouter";
import { AppError } from "../../shared/error";

/**
 * Structured JSON representation of an extracted lead record.
 */
export interface StructuredExtractedLead {
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  industry?: string;
  companySize?: string;
  jobTitle?: string;
  city?: string;
  state?: string;
  country?: string;
  language?: string;
  pinCode?: string;
  territory?: string;
  product?: string;
  budget?: string | number;
  source?: string;
  status?: string;
  assignedToId?: string;
  externalId?: string;
  tags?: string;
  note?: string;
  notes?: string;
  website?: string;
  address?: string;
  customFields?: Record<string, string>;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

const PHONE_REGEX =
  /(?:\+?\d{1,3}[-.\s]?)?(?:\(\d{2,5}\)[-.\s]?|\d{2,5}[-.\s])?\d{3,5}[-.\s]?\d{3,6}\b|\b0?[6-9]\d{9}\b|\b[6-9]\d{4}[\s-]\d{5}\b|\b\d{10,12}\b/;

const URL_REGEX =
  /(?:https?:\/\/|www\.)[^\s,;"'<>]+|[a-zA-Z0-9.-]+\.(?:com|org|io|net|co|in|ai|app|tech)(?:\/[^\s,;"'<>]*)?/i;

const PAGE_ARTIFACT_REGEX =
  /^(?:page\s+\d+(?:\s+of\s+\d+)?|\d+\s*\/\s*\d+|confidential|generated\s+on\b.*|report\s+date:?.*|all\s+rights\s+reserved.*|---+\s*page\s*\d+\s*---+)$/i;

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
  "website",
  "address",
]);

function cleanExtractedText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/[\u00A0\u2000-\u200B\u3000]/g, " ")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'");
}

function isLikelyPhone(candidate: string): boolean {
  const trimmed = candidate.trim();
  if (!trimmed) return false;
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(trimmed)) return false;
  if (/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(trimmed)) return false;
  const digits = trimmed.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15;
}

function extractPhoneFromText(text: string): string | null {
  const withoutEmails = text.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    " "
  );
  const withoutFax = withoutEmails.replace(/fax\s*[:=-]?\s*[\d\s\-()]+/gi, " ");
  const matches = withoutFax.match(new RegExp(PHONE_REGEX.source, "g"));
  if (!matches) return null;
  for (const m of matches) {
    if (isLikelyPhone(m)) {
      return m.trim();
    }
  }
  return null;
}

function extractUrlFromText(text: string): string | null {
  const match = text.match(URL_REGEX);
  return match ? match[0].trim() : null;
}

const INDIAN_STATES_REGEX =
  /\b(Andhra Pradesh|Arunachal Pradesh|Assam|Bihar|Chhattisgarh|Goa|Gujarat|Haryana|Himachal Pradesh|Jharkhand|Karnataka|Kerala|Madhya Pradesh|Maharashtra|Manipur|Meghalaya|Mizoram|Nagaland|Odisha|Punjab|Rajasthan|Sikkim|Tamil Nadu|Telangana|Tripura|Uttar Pradesh|Utter Pradesh|Uttarakhand|West Bengal|Delhi|Chandigarh|Dadra and Nagar Haveli|Dadra & Nagar Haveli)\b/i;

const NON_PERSON_KEYWORDS_REGEX =
  /\b(market|road|street|floor|bldg|building|nagar|sector|complex|chowk|lane|bazaar|marg|industrial|estate|area|park|phase|highway|plant|unit|shed|plot|village|vill|gut|survey|dist|district|state|india|pin|zip|pvt|ltd|limited|corporation|inc|co|company|enterprises|solutions|services|industries|holding|holdings|manufacturers|individual|valves|cables|pipes|tubes|wires|metals|fire|safety|equipments|controls|electrotech|telecom|communication|engineering)\b/i;

const CONTINUATION_START_REGEX =
  /^(?:[&/,\-–—)]|pvt|ltd|limited|solutions|services|technologies|corporation|enterprises|industries|consulting|group|laboratories|products|nagar|marg|floor|phase|sector|road|street|dist|state|india|pin\b|\d{5,}\b|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/i;

const CONTINUATION_END_REGEX = /[&/,\-–—(]|(?:for|of|in|at|and|&|near|opp|opp\.|nr|nr\.|dist|phase|sector)$/i;

function sanitizePlaceholder(val?: string | null): string | null {
  if (!val) return null;
  const trimmed = val.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed === "..." ||
    trimmed === "-" ||
    trimmed === "--" ||
    trimmed.toLowerCase() === "n/a" ||
    trimmed.toLowerCase() === "none" ||
    trimmed.toLowerCase() === "null"
  ) {
    return null;
  }
  return trimmed;
}

function isCleanPersonName(name?: string | null): boolean {
  if (!name || typeof name !== "string") return false;
  const trimmed = name.trim();
  if (trimmed.length < 3 || trimmed.length > 40) return false;
  if (/\d/.test(trimmed)) return false;
  if (NON_PERSON_KEYWORDS_REGEX.test(trimmed)) return false;
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 4;
}

function groupStreamLines(lines: string[]): string[] {
  const groups: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const prevLine = current.length > 0 ? current[current.length - 1] : "";
    const isContinuation =
      current.length > 0 &&
      (CONTINUATION_END_REGEX.test(prevLine) ||
        CONTINUATION_START_REGEX.test(trimmed) ||
        /^[a-z]/.test(trimmed) ||
        /^\d+$/.test(trimmed));

    if (isContinuation) {
      current.push(trimmed);
    } else {
      if (current.length > 0) {
        groups.push(current.join(" "));
      }
      current = [trimmed];
    }
  }
  if (current.length > 0) {
    groups.push(current.join(" "));
  }
  return groups;
}

function deriveNameFromEmail(email: string): string {
  const parts = email.split("@");
  const local = (parts[0] || "").toLowerCase().trim();
  const domain = (parts[1] || "").split(".")[0] || "";

  const genericLocalNames = new Set([
    "info",
    "contact",
    "admin",
    "support",
    "sales",
    "office",
    "mail",
    "help",
    "helpdesk",
    "service",
    "services",
    "team",
    "inquiry",
    "enquiry",
    "customercare",
    "hello",
    "billing",
  ]);

  if (genericLocalNames.has(local) && domain && domain.length >= 2) {
    const cleanedDomain = domain.replace(/[^a-zA-Z0-9]/g, "");
    if (cleanedDomain.length > 0) {
      const capDomain = cleanedDomain.charAt(0).toUpperCase() + cleanedDomain.slice(1);
      return `${capDomain} Contact`;
    }
  }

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

/**
 * Builds a validated, structured LeadCSVRow from a raw key-value map.
 * Preserves canonical lead fields and routes website/address/custom headers
 * cleanly to customFields without database schema modifications.
 * Requires at least an email or a valid phone number.
 */
export function buildLeadRowFromMap(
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

  if (email) {
    const extracted = email.match(EMAIL_REGEX);
    email = extracted ? extracted[0].replace(/[.,;:/\\]+$/, "") : "";
  }
  if (phone) {
    const extractedPhone = extractPhoneFromText(phone);
    phone = extractedPhone || "";
  }

  // A lead record MUST have an email or a valid phone number to be contactable
  if (!email && !phone) {
    return null;
  }

  const website = rowData.website || customFields.website || "";
  const address = rowData.address || customFields.address || "";

  if (website) {
    customFields.website = website;
  }
  if (address) {
    customFields.address = address;
  }

  let name = (rowData.name || "").trim();
  if (!name && email) {
    name = deriveNameFromEmail(email);
  }
  if (!name && phone) {
    name = rowData.company
      ? `${rowData.company} Contact`
      : `Lead ${phone.replace(/\D/g, "").slice(-4) || "Contact"}`;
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
    website: website || undefined,
    address: address || undefined,
    customFields: Object.keys(customFields).length > 0 ? customFields : {},
  };

  return leadRow;
}

function splitTableLine(line: string, delimiter: string | RegExp): string[] {
  return line
    .split(delimiter)
    .map((cell) => cell.trim())
    .filter((cell, idx, arr) => {
      if ((idx === 0 || idx === arr.length - 1) && cell === "" && String(delimiter).includes("|")) {
        return false;
      }
      return true;
    });
}

/**
 * Strategy 1: Horizontal table rows with header line.
 * Supports pipe, tab, semicolon, comma, or multi-space delimiters,
 * multiline wrapped table cells, and page breaks.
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

  for (let i = 0; i < Math.min(lines.length, 100); i++) {
    const line = lines[i];
    if (!line || PAGE_ARTIFACT_REGEX.test(line)) continue;

    for (const { splitter } of candidateDelimiters) {
      const cells = splitTableLine(line, splitter);
      if (cells.length < 2 || cells.length > 25) continue;

      const canonicalHeaders = cells.map((c) => HEADER_ALIASES[cleanHeaderString(c)] ?? "");
      const matchedCount = canonicalHeaders.filter(Boolean).length;
      const hasIdentityCol = canonicalHeaders.some((h) =>
        ["name", "email", "phone", "company"].includes(h)
      );

      const isValidHeader =
        matchedCount >= 2 &&
        hasIdentityCol &&
        (matchedCount / cells.length >= 0.3 || matchedCount >= 3);

      if (isValidHeader) {
        const results: LeadCSVRow[] = [];

        for (let r = i + 1; r < lines.length; r++) {
          const rowLine = lines[r];
          if (!rowLine || PAGE_ARTIFACT_REGEX.test(rowLine)) continue;

          let rowCells = splitTableLine(rowLine, splitter);
          if (rowCells.length < 2) continue;

          // Skip repeated header row on new page
          const repeatedHeaderMatches = rowCells.filter(
            (c) => Boolean(HEADER_ALIASES[cleanHeaderString(c)])
          ).length;
          if (
            repeatedHeaderMatches >= 2 &&
            rowCells.every((c) => Boolean(HEADER_ALIASES[cleanHeaderString(c)]))
          ) {
            continue;
          }

          // Handle multiline cell wrapping if next line is continuation text
          while (rowCells.length < cells.length && r + 1 < lines.length) {
            const nextLine = lines[r + 1];
            if (!nextLine || PAGE_ARTIFACT_REGEX.test(nextLine)) break;
            const nextCells = splitTableLine(nextLine, splitter);
            if (nextCells.length + rowCells.length <= cells.length + 1) {
              if (nextCells.length > 0) {
                rowCells[rowCells.length - 1] += " " + nextCells[0];
                rowCells.push(...nextCells.slice(1));
              }
              r++;
            } else {
              break;
            }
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
 * Strategy 2: Headerless delimited table rows.
 * Detects consistent tabular patterns without column header labels.
 */
function parseHeaderlessTableRows(
  lines: string[],
  defaultSource: string
): LeadCSVRow[] {
  const candidateDelimiters: Array<{ name: string; splitter: string | RegExp }> = [
    { name: "pipe", splitter: "|" },
    { name: "tab", splitter: "\t" },
    { name: "semicolon", splitter: ";" },
    { name: "comma", splitter: "," },
    { name: "multispace", splitter: /\s{2,}/ },
  ];

  for (const { splitter } of candidateDelimiters) {
    const rowCandidates: string[][] = [];

    for (const rawLine of lines) {
      if (!rawLine || PAGE_ARTIFACT_REGEX.test(rawLine)) continue;
      const cells = splitTableLine(rawLine, splitter);
      if (cells.length >= 2 && cells.length <= 15) {
        rowCandidates.push(cells);
      }
    }

    if (rowCandidates.length < 2) continue;

    const colCountFreq: Record<number, number> = {};
    for (const r of rowCandidates) {
      colCountFreq[r.length] = (colCountFreq[r.length] || 0) + 1;
    }
    const dominantColCount = Number(
      Object.entries(colCountFreq).sort((a, b) => b[1] - a[1])[0]?.[0] || 0
    );
    if (dominantColCount < 2) continue;

    const matchingRows = rowCandidates.filter((r) => r.length === dominantColCount);
    if (matchingRows.length < 2) continue;

    const emailCols: number[] = [];
    const phoneCols: number[] = [];
    const urlCols: number[] = [];

    for (let c = 0; c < dominantColCount; c++) {
      let emailMatches = 0;
      let phoneMatches = 0;
      let urlMatches = 0;
      for (const r of matchingRows) {
        if (EMAIL_REGEX.test(r[c])) emailMatches++;
        if (isLikelyPhone(r[c])) phoneMatches++;
        if (URL_REGEX.test(r[c])) urlMatches++;
      }
      if (emailMatches >= Math.max(1, Math.floor(matchingRows.length * 0.3))) {
        emailCols.push(c);
      }
      if (phoneMatches >= Math.max(1, Math.floor(matchingRows.length * 0.3))) {
        phoneCols.push(c);
      }
      if (urlMatches >= Math.max(1, Math.floor(matchingRows.length * 0.3))) {
        urlCols.push(c);
      }
    }

    if (emailCols.length === 0 && phoneCols.length === 0) continue;

    let nameCol = -1;
    for (let c = 0; c < dominantColCount; c++) {
      if (emailCols.includes(c) || phoneCols.includes(c) || urlCols.includes(c)) continue;
      const nameLikes = matchingRows.filter((r) => {
        const val = r[c].trim();
        return (
          val.length >= 3 &&
          val.length <= 40 &&
          !/\d/.test(val) &&
          val.split(/\s+/).length <= 4
        );
      }).length;
      if (nameLikes >= Math.max(1, Math.floor(matchingRows.length * 0.3))) {
        nameCol = c;
        break;
      }
    }

    const results: LeadCSVRow[] = [];
    for (const r of matchingRows) {
      const rawMap: Record<string, string> = {};
      if (nameCol >= 0 && r[nameCol]) rawMap.name = r[nameCol];
      if (emailCols.length > 0 && r[emailCols[0]]) rawMap.email = r[emailCols[0]];
      if (phoneCols.length > 0 && r[phoneCols[0]]) rawMap.phone = r[phoneCols[0]];
      if (urlCols.length > 0 && r[urlCols[0]]) rawMap.website = r[urlCols[0]];

      const usedCols = new Set([nameCol, ...emailCols, ...phoneCols, ...urlCols]);
      const unusedCols = Array.from({ length: dominantColCount }, (_, i) => i).filter(
        (i) => !usedCols.has(i)
      );

      if (unusedCols.length > 0 && r[unusedCols[0]]) {
        rawMap.company = r[unusedCols[0]];
      }
      if (unusedCols.length > 1 && r[unusedCols[1]]) {
        rawMap.city = r[unusedCols[1]];
      }
      if (unusedCols.length > 2 && r[unusedCols[2]]) {
        rawMap.jobTitle = r[unusedCols[2]];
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

  return [];
}

/**
 * Strategy 3: Stacked cell table parsing for PDFs where pdf-parse outputs one cell per line.
 */
function parseStackedCellTable(
  lines: string[],
  defaultSource: string
): LeadCSVRow[] {
  const nonEmptyLines = lines
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !PAGE_ARTIFACT_REGEX.test(l));

  for (let start = 0; start < Math.min(nonEmptyLines.length, 30); start++) {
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
 * Strategy 4: Key-value block or labeled line parsing ("Name: Rahul\nPhone: 9876543210").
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
      if (currentCanonicalKeys.has("name") || currentCanonicalKeys.has("email")) {
        const built = buildLeadRowFromMap(currentRecord, defaultSource);
        if (built) {
          results.push(built);
        }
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

    if (
      linePairs.length >= 2 &&
      currentCanonicalKeys.has("name") &&
      (currentCanonicalKeys.has("phone") || currentCanonicalKeys.has("email"))
    ) {
      flushCurrent();
    }

    if (results.length >= 1000) break;
  }

  flushCurrent();
  return results;
}

/**
 * Strategy 5: Multi-line contact card or block parser.
 * Groups records separated by blank lines or dividers, extracting
 * Name, Title, Company, Phone, Email, Website, and Address.
 */
function parseContactCardsOrBlocks(
  extractedText: string,
  defaultSource: string
): LeadCSVRow[] {
  const rawBlocks = extractedText
    .split(/(?:\r?\n\s*){2,}|(?:\r?\n\s*[-–—_=*]{3,}\s*\r?\n)/)
    .map((b) => b.trim())
    .filter((b) => b.length > 0);

  const results: LeadCSVRow[] = [];

  for (const block of rawBlocks) {
    const lines = block
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !PAGE_ARTIFACT_REGEX.test(l));

    if (lines.length === 0) continue;

    // If block contains multiple distinct lines with contact info, it's a contact list, not a single card
    const contactLineCount = lines.filter((l) => EMAIL_REGEX.test(l) || extractPhoneFromText(l)).length;
    if (contactLineCount > 1) {
      continue;
    }

    let email = "";
    let phone = "";
    let website = "";
    let jobTitle = "";
    let address = "";
    let name = "";
    let company = "";
    let city = "";

    const unassignedLines: string[] = [];

    for (const line of lines) {
      const kvMatch = line.match(/^([a-zA-Z\s]{2,20})\s*[:=-]\s*(.*)$/);
      if (kvMatch) {
        const key = cleanHeaderString(kvMatch[1]);
        const canonical = HEADER_ALIASES[key];
        const val = kvMatch[2].trim();
        if (canonical === "email" && !email) {
          email = val;
          continue;
        } else if (canonical === "phone" && !phone) {
          phone = val;
          continue;
        } else if (canonical === "name" && !name) {
          name = val;
          continue;
        } else if (canonical === "company" && !company) {
          company = val;
          continue;
        } else if (canonical === "jobTitle" && !jobTitle) {
          jobTitle = val;
          continue;
        } else if (canonical === "website" && !website) {
          website = val;
          continue;
        } else if (canonical === "address" && !address) {
          address = val;
          continue;
        } else if (canonical === "city" && !city) {
          city = val;
          continue;
        }
      }

      const em = line.match(EMAIL_REGEX);
      if (em && !email) {
        email = em[0];
      }

      const ph = extractPhoneFromText(line);
      if (ph && !phone) {
        phone = ph;
      }

      const url = extractUrlFromText(line);
      if (url && !website) {
        website = url;
      }

      let remaining = line;
      if (em) remaining = remaining.replace(em[0], " ");
      if (ph) remaining = remaining.replace(ph, " ");
      if (url) remaining = remaining.replace(url, " ");
      remaining = remaining.replace(/^[-–—•*\d.)]+\s*/, "").trim();

      if (remaining.length > 0) {
        unassignedLines.push(remaining);
      }
    }

    for (const cand of unassignedLines) {
      const cleanCand = cleanHeaderString(cand);
      if (
        !cleanCand ||
        HEADER_ALIASES[cleanCand] ||
        /^(?:phone|tel|mob|mobile|cell|email|mail|website|web|url|address|city|country|state|fax|pin|zip)\b/i.test(
          cand
        )
      ) {
        continue;
      }

      if (
        !jobTitle &&
        /\b(?:engineer|manager|director|developer|designer|consultant|head|lead|vp|ceo|cto|coo|cfo|founder|president|executive|officer|specialist|analyst)\b/i.test(
          cand
        )
      ) {
        jobTitle = cand;
        continue;
      }

      if (
        !company &&
        /\b(?:inc|ltd|llc|llp|technologies|solutions|corp|enterprises|ventures|services|labs|consulting|group|infotech)\b/i.test(
          cand
        )
      ) {
        company = cand;
        continue;
      }

      if (
        !address &&
        /\b(?:road|street|st|lane|ave|avenue|nagar|sector|floor|bldg|building|park|marg|complex|pin\s*\d{6}|zip\s*\d{5})\b/i.test(
          cand
        )
      ) {
        address = cand;
        continue;
      }

      if (!name && cand.length <= 40 && !/\d/.test(cand) && cand.split(/\s+/).length <= 4) {
        name = cand;
        continue;
      }

      if (!company) {
        company = cand;
      }
    }

    if (!email && !phone) continue;

    const rawMap: Record<string, string> = {
      name,
      email,
      phone,
      company,
      jobTitle,
      website,
      address,
      city,
    };

    const built = buildLeadRowFromMap(rawMap, defaultSource);
    if (built) {
      results.push(built);
      if (results.length >= 1000) return results;
    }
  }

  return results;
}

/**
 * Strategy 6: Contact line heuristic parser supporting single-line entries with Email OR Phone.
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
    if (!name && phone) {
      name = company
        ? `${company} Contact`
        : `Lead ${phone.replace(/\D/g, "").slice(-4) || "Contact"}`;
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
 * Strategy 7: AI fallback via modelRouter when heuristic extraction finds 0 leads.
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
        'You extract CRM lead contact records from document text. Return strictly valid JSON with shape: {"leads": [{"name": string, "email"?: string, "phone"?: string, "company"?: string, "jobTitle"?: string, "website"?: string, "address"?: string, "city"?: string, "state"?: string, "country"?: string, "industry"?: string, "notes"?: string}]}. Include only real contact/lead records that have a name and at least an email or phone number.',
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

/**
 * Strategy 0: Multi-page, multi-layout contact directory parser.
 * Handles PDFs with dual-stream text rendering (sequential row numbers in Stream 1,
 * and names/addresses/director blocks in Stream 2) as well as composite director columns.
 * Supports both compact directory tables (Layout A) and multi-column contact layouts (Layout B)
 * without hardcoding company names, contact names, or page numbers.
 */
export function parsePdfDirectoryPages(
  pages: Array<{ text: string; num?: number }>,
  defaultSource: string
): LeadCSVRow[] {
  const leads: LeadCSVRow[] = [];
  const seenKeys = new Set<string>();

  function addCandidate(lead: {
    name?: string | null;
    email?: string | null;
    phone?: string | null;
    company?: string | null;
    jobTitle?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
    website?: string | null;
  }) {
    const email = sanitizePlaceholder(lead.email);
    const phone = sanitizePlaceholder(lead.phone);
    if (!email && !phone) return;

    const key = email
      ? `email:${email.toLowerCase()}`
      : `phone:${(phone || "").replace(/\D/g, "")}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);

    let name = sanitizePlaceholder(lead.name);
    if (!isCleanPersonName(name)) {
      if (email) {
        name = deriveNameFromEmail(email);
      } else if (lead.company && isCleanPersonName(`${lead.company} Contact`)) {
        name = `${lead.company} Contact`;
      } else if (phone) {
        name = `Lead ${phone.replace(/\D/g, "").slice(-4) || "Contact"}`;
      } else {
        name = "Lead Contact";
      }
    }

    const customFields: Record<string, string> = {};
    if (lead.address) customFields.address = lead.address;
    if (lead.website) customFields.website = lead.website;

    leads.push({
      name: name || "Lead Contact",
      email: email || undefined,
      phone: phone || undefined,
      company: sanitizePlaceholder(lead.company) || undefined,
      jobTitle: sanitizePlaceholder(lead.jobTitle) || undefined,
      address: sanitizePlaceholder(lead.address) || undefined,
      city: sanitizePlaceholder(lead.city) || undefined,
      state: sanitizePlaceholder(lead.state) || undefined,
      status: "NEW",
      source: defaultSource,
      customFields: Object.keys(customFields).length > 0 ? customFields : {},
    });
  }

  for (let p = 0; p < pages.length; p++) {
    const rawLines = cleanExtractedText(pages[p]?.text || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    if (rawLines.length === 0) continue;

    // Normalize lines where leading serial number touches text: e.g. "1CEO" -> "1 CEO"
    const lines = rawLines.map((line) =>
      line.replace(/^(\d{1,3})([A-Za-z])/, "$1 $2")
    );

    // Step 1: Detect serial number lines
    const serialEntries: Array<{ num: number; lineIdx: number; inlineText: string }> = [];
    let lastNum: number | null = null;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const m = line.match(/^(\d{1,3})(?:\s+(.*))?$/);
      if (m) {
        const num = parseInt(m[1], 10);
        if (
          lastNum === null ||
          num === lastNum + 1 ||
          (num > lastNum && num <= lastNum + 3)
        ) {
          lastNum = num;
          serialEntries.push({ num, lineIdx: i, inlineText: m[2] || "" });
        }
      }
    }

    if (serialEntries.length >= 2) {
      // Reconstruct serial rows
      const s1Rows: Array<{ num: number; text: string }> = [];
      for (let s = 0; s < serialEntries.length; s++) {
        const curr = serialEntries[s];
        const nextLineIdx =
          s + 1 < serialEntries.length
            ? serialEntries[s + 1].lineIdx
            : curr.lineIdx + 1;

        const itemLines: string[] = [];
        if (curr.inlineText) itemLines.push(curr.inlineText);
        for (let j = curr.lineIdx + 1; j < nextLineIdx; j++) {
          itemLines.push(lines[j]);
        }
        s1Rows.push({
          num: curr.num,
          text: itemLines.join(" ").trim(),
        });
      }

      // Everything after the last serial entry's lines belongs to Stream 2
      const lastEntry = serialEntries[serialEntries.length - 1];
      const avgSpan =
        Math.round(
          (lastEntry.lineIdx - serialEntries[0].lineIdx) / (serialEntries.length - 1)
        ) || 1;
      const stream2StartIdx = lastEntry.lineIdx + avgSpan;
      const s2Lines = lines.slice(stream2StartIdx);
      const s2Groups = groupStreamLines(s2Lines);

      // On multi-stream tables where column 1-2 was printed first and column 3-4 printed second,
      // s1Rows and s2Groups correspond closely
      const isDualStreamLayout = Math.abs(s1Rows.length - s2Groups.length) <= 5;

      for (let i = 0; i < s1Rows.length; i++) {
        const s1 = s1Rows[i];
        const s2 = isDualStreamLayout ? s2Groups[i] || "" : "";
        const combined = `${s1.text} ${s2}`.trim();

        const em = combined.match(EMAIL_REGEX);
        const email = em ? em[0] : null;
        const phone = extractPhoneFromText(combined);

        let jobTitle: string | null = null;
        const desigMatch = combined.match(
          /\b(Managing Director|Chief Executive|Director|President|Chairman|CEO|CFO|CMO|Founder)\b/i
        );
        if (desigMatch) jobTitle = desigMatch[1];

        let name: string | null = null;
        const directorMatch = combined.match(
          /(?:Managing director|Chief Executive|Director|President|Chairman|CEO)\s*[:=-]\s*([A-Za-z\s.]+?)(?:[,;]|\s+Phone|\s+Tel|\s+Email|\s+Fax|$)/i
        );
        if (directorMatch && isCleanPersonName(directorMatch[1])) {
          name = directorMatch[1].trim();
        }

        if (!name) {
          const prefixMatch = combined.match(
            /\b(Shri|Mr\.|Ms\.|Dr\.|Prof\.)\s+([A-Za-z\s.]+?)(?:[,;]|\s+Phone|\s+Tel|\s+Email|\s+Fax|$)/i
          );
          if (prefixMatch && isCleanPersonName(prefixMatch[0])) {
            name = prefixMatch[0].trim();
          }
        }

        if (!name && s2 && isDualStreamLayout) {
          let cleanS2 = s2;
          if (email)
            cleanS2 = cleanS2.replace(
              new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
              " "
            );
          if (phone)
            cleanS2 = cleanS2.replace(
              new RegExp(phone.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
              " "
            );
          cleanS2 = cleanS2.replace(/[\/–—•*,]+/g, " ").replace(/\s+/g, " ").trim();
          const words = cleanS2.split(/\s+/).filter(Boolean);
          if (words.length >= 2) {
            const candidateName = words.slice(0, 2).join(" ");
            if (isCleanPersonName(candidateName)) {
              name = candidateName;
            }
          }
        }

        let state: string | null = null;
        let city: string | null = null;
        const stateMatch = combined.match(INDIAN_STATES_REGEX);
        if (stateMatch) {
          state = stateMatch[0];
          const afterState = combined
            .slice(combined.indexOf(state) + state.length)
            .trim();
          const cityCandidate = afterState.split(/[\s,]+/)[0];
          if (
            cityCandidate &&
            !EMAIL_REGEX.test(cityCandidate) &&
            !/\d/.test(cityCandidate)
          ) {
            city = cityCandidate;
          }
        }

        let company: string | null = null;
        let cleanS1 = s1.text;
        if (email)
          cleanS1 = cleanS1.replace(
            new RegExp(email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
            " "
          );
        if (phone)
          cleanS1 = cleanS1.replace(
            new RegExp(phone.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
            " "
          );
        if (jobTitle)
          cleanS1 = cleanS1.replace(new RegExp(`\\b${jobTitle}\\b`, "i"), " ");
        if (state)
          cleanS1 = cleanS1.replace(new RegExp(`\\b${state}\\b`, "i"), " ");
        if (city)
          cleanS1 = cleanS1.replace(new RegExp(`\\b${city}\\b`, "i"), " ");
        cleanS1 = cleanS1.replace(/[.\s\-–—,/]+/g, " ").trim();
        if (cleanS1.length > 2 && !/^\d+$/.test(cleanS1)) {
          company = cleanS1;
        }

        if (email || phone) {
          addCandidate({
            name,
            email,
            phone,
            company,
            jobTitle,
            state,
            city,
          });
        }
      }

      // Also process Stream 2 groups independently (capturing director blocks, addresses, or additional contacts)
      for (const g of s2Groups) {
        const em = g.match(EMAIL_REGEX);
        const email = em ? em[0] : null;
        const phone = extractPhoneFromText(g);

        if (email || phone) {
          let name: string | null = null;
          let jobTitle: string | null = null;
          let company: string | null = null;
          let address: string | null = null;

          const directorMatch = g.match(
            /(?:Managing director|Chief Executive|Director|President|Chairman|CEO)\s*[:=-]\s*([A-Za-z\s.]+?)(?:[,;]|\s+Phone|\s+Tel|\s+Email|\s+Fax|$)/i
          );
          if (directorMatch && isCleanPersonName(directorMatch[1])) {
            name = directorMatch[1].trim();
            jobTitle = directorMatch[0].split(/[:=-]/)[0].trim();
          }

          if (!name) {
            const prefixMatch = g.match(
              /\b(Shri|Mr\.|Ms\.|Dr\.|Prof\.)\s+([A-Za-z\s.]+?)(?:[,;]|\s+Phone|\s+Tel|\s+Email|\s+Fax|$)/i
            );
            if (prefixMatch && isCleanPersonName(prefixMatch[0])) {
              name = prefixMatch[0].trim();
            }
          }

          const plantMatch = g.match(
            /(?:Main plant|Unit|Plot|Flat|Shed|Vill|Gut No|Survey No|H\.NO)\s*[:=,-]?\s*([^\n]+)/i
          );
          if (plantMatch) {
            address = plantMatch[0].trim();
          }

          addCandidate({
            name,
            email,
            phone,
            company,
            jobTitle,
            address,
          });
        }
      }
    }
  }

  console.info("[PDF Directory Extraction Diagnostic]", {
    totalPages: pages.length,
    reconstructedLeads: leads.length,
    withEmail: leads.filter((l) => Boolean(l.email)).length,
    withPhone: leads.filter((l) => Boolean(l.phone)).length,
    withCompany: leads.filter((l) => Boolean(l.company)).length,
  });

  return leads;
}

/**
 * Main entrance point for unstructured file extraction (PDF, Word, PPT, Image, Text).
 */
export async function extractLeadsFromUnstructuredFile(
  file: Express.Multer.File
): Promise<LeadCSVRow[]> {
  const extension = file.originalname.split(".").pop()?.toLowerCase() || "";
  const mime = (file.mimetype || "").toLowerCase();

  let extractedText = "";
  let pdfPages: Array<{ text: string; num?: number }> = [];

  try {
    if (extension === "pdf" || mime === "application/pdf") {
      const pdfRes = await extractPdfText(file.buffer);
      extractedText = pdfRes.text;
      pdfPages = pdfRes.pages;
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

  const nonWhitespace = (extractedText || "").replace(/[\s\x00-\x1F\x7F-\x9F]+/g, "");
  const hasAlphabetic = /[a-zA-Z]/.test(nonWhitespace);

  if (nonWhitespace.length < 5 || !hasAlphabetic) {
    if (extension === "pdf" || mime === "application/pdf") {
      throw AppError.badRequest(
        "No readable text could be extracted from this PDF. It appears to be a scanned or image-only PDF without selectable text. OCR is required but unavailable. Please upload a text-based PDF, CSV, or Excel file."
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

  const cleanedText = cleanExtractedText(extractedText);

  // Normalize glued phone boundaries often produced by pdf-parse when table cells touch
  const normalizedText = cleanedText.replace(
    /(?<=[a-zA-Z])(?=\+?\d[\d\s()-]{8,}\d)/g,
    "  "
  );

  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Strategy 0: Multi-page multi-layout directory parser (Layout A & Layout B)
  if ((extension === "pdf" || mime === "application/pdf") && pdfPages.length > 0) {
    const directoryLeads = parsePdfDirectoryPages(pdfPages, defaultSource);
    if (directoryLeads.length > 0) {
      console.info("[Lead Import Diagnostic]", {
        fileType: extension,
        pagesProcessed: pdfPages.length,
        extractedTextLength: extractedText.length,
        strategy: "parsePdfDirectoryPages",
        recordsExtracted: directoryLeads.length,
      });
      return directoryLeads;
    }
  }

  // Strategy 1: Delimited or multi-space table rows with headers
  const delimitedLeads = parseDelimitedTableRows(lines, defaultSource);
  if (delimitedLeads.length > 0) {
    console.info("[Lead Import Diagnostic]", {
      fileType: extension,
      pagesProcessed: pdfPages.length,
      extractedTextLength: extractedText.length,
      strategy: "parseDelimitedTableRows",
      recordsExtracted: delimitedLeads.length,
    });
    return delimitedLeads;
  }

  // Strategy 2: Headerless delimited table rows
  const headerlessLeads = parseHeaderlessTableRows(lines, defaultSource);
  if (headerlessLeads.length > 0) {
    console.info("[Lead Import Diagnostic]", {
      fileType: extension,
      pagesProcessed: pdfPages.length,
      extractedTextLength: extractedText.length,
      strategy: "parseHeaderlessTableRows",
      recordsExtracted: headerlessLeads.length,
    });
    return headerlessLeads;
  }

  // Strategy 3: Stacked cell table (one cell per line after a header block)
  const stackedLeads = parseStackedCellTable(lines, defaultSource);
  if (stackedLeads.length > 0) {
    console.info("[Lead Import Diagnostic]", {
      fileType: extension,
      pagesProcessed: pdfPages.length,
      extractedTextLength: extractedText.length,
      strategy: "parseStackedCellTable",
      recordsExtracted: stackedLeads.length,
    });
    return stackedLeads;
  }

  // Strategy 4: Key-value labeled blocks/lines
  const kvLeads = parseKeyValueRecords(normalizedText, defaultSource);
  if (kvLeads.length > 0) {
    console.info("[Lead Import Diagnostic]", {
      fileType: extension,
      pagesProcessed: pdfPages.length,
      extractedTextLength: extractedText.length,
      strategy: "parseKeyValueRecords",
      recordsExtracted: kvLeads.length,
    });
    return kvLeads;
  }

  // Strategy 5: Multi-line contact cards or blocks
  const cardLeads = parseContactCardsOrBlocks(normalizedText, defaultSource);
  if (cardLeads.length > 0) {
    console.info("[Lead Import Diagnostic]", {
      fileType: extension,
      pagesProcessed: pdfPages.length,
      extractedTextLength: extractedText.length,
      strategy: "parseContactCardsOrBlocks",
      recordsExtracted: cardLeads.length,
    });
    return cardLeads;
  }

  // Strategy 6: Contact line heuristic parser (email OR phone)
  const heuristicLeads = parseContactLinesHeuristic(lines, defaultSource);
  if (heuristicLeads.length > 0) {
    console.info("[Lead Import Diagnostic]", {
      fileType: extension,
      pagesProcessed: pdfPages.length,
      extractedTextLength: extractedText.length,
      strategy: "parseContactLinesHeuristic",
      recordsExtracted: heuristicLeads.length,
    });
    return heuristicLeads;
  }

  // Strategy 7: AI modelRouter fallback for unstructured prose
  const aiLeads = await extractLeadsWithAiFallback(normalizedText, defaultSource);
  if (aiLeads.length > 0) {
    console.info("[Lead Import Diagnostic]", {
      fileType: extension,
      pagesProcessed: pdfPages.length,
      extractedTextLength: extractedText.length,
      strategy: "extractLeadsWithAiFallback",
      recordsExtracted: aiLeads.length,
    });
    return aiLeads;
  }

  console.warn("[Lead Import Diagnostic] No readable lead records could be retrieved", {
    fileType: extension,
    pagesProcessed: pdfPages.length,
    extractedTextLength: extractedText.length,
    linesCount: lines.length,
  });

  if (extension === "pdf" || mime === "application/pdf") {
    throw AppError.badRequest(
      "No readable lead records could be retrieved from this PDF. Please ensure the PDF contains contact text or table rows."
    );
  }

  throw AppError.badRequest(
    "Could not automatically identify any valid leads (missing emails or phone numbers in the document)."
  );
}
