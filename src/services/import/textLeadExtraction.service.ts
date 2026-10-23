import { LeadStatus } from "@prisma/client";
import { modelRouter } from "../ai/core/modelRouter";
import { normalizeImportPhone, normalizeImportStatus } from "../../config/leadImportSchema";

export interface ExtractedLeadItem {
  name: string;
  company?: string | null;
  email?: string | null;
  phone?: string | null;
  jobTitle?: string | null; // Designation / Role
  city?: string | null;
  state?: string | null;
  country?: string | null;
  budget?: number | null;
  source?: string | null;
  status?: LeadStatus;
  tags?: string[];
  note?: string | null;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
const PHONE_REGEX = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,4}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}|\b\d{3}[-.\s]\d{4}\b/;

/**
 * Intelligent Unstructured Text Lead Extraction Engine
 * Uses Groq LLM (FAST/REASONING) when available, with a powerful heuristic rule-based fallback.
 */
export async function extractLeadsFromText(rawText: string): Promise<ExtractedLeadItem[]> {
  const text = (rawText || "").trim();
  if (!text || text.length < 3) {
    return [];
  }

  // 1. Attempt AI-powered extraction first
  try {
    const aiLeads = await extractWithAI(text);
    if (aiLeads && aiLeads.length > 0) {
      return aiLeads;
    }
  } catch (err: any) {
    console.warn("[TextLeadExtraction] AI extraction failed or unavailable, falling back to heuristic parsing:", err?.message);
  }

  // 2. Heuristic rule-based fallback
  return parseHeuristically(text);
}

/**
 * AI-powered extraction using Groq
 */
async function extractWithAI(text: string): Promise<ExtractedLeadItem[] | null> {
  const systemPrompt = `You are an expert CRM data extraction engine.
Your task is to analyze unstructured text copied and pasted by users and extract all distinct individual leads or business contacts.
The text may contain one lead or multiple leads in formats such as:
- Freeform text notes or emails
- Contact cards, signatures, LinkedIn profile blurbs
- Key-value pairs (e.g. Name: John Doe, Email: john@example.com)
- Tabular, bulleted, or comma-separated lists

For each lead found, extract the following fields:
- "name": string (Full name of the contact. Required. If person's name is not explicitly written, use contact or company identifier, but NEVER invent a fake personal name like John Doe)
- "company": string or null (Company / Organization name)
- "email": string or null (Email address provided for this contact. Extract what is explicitly written as the email address, so that validation can verify it. If none is present, set to null)
- "phone": string or null (Phone/mobile number)
- "jobTitle": string or null (Designation / Role / Job Title, e.g. CEO, Sales Director, Product Manager)
- "city": string or null (City / Location)
- "state": string or null (State / Region)
- "country": string or null (Country)
- "budget": number or null (Numeric estimated deal value or budget if specified)
- "source": string or null (e.g. "LinkedIn", "Referral", "Email", "Website", "Pasted Text")
- "status": string ("NEW", "WARM", "HOT", or "DEAD", default "NEW")
- "tags": array of strings (e.g. industry, technology, interest)
- "note": string or null (Any extra notes, requirements, or relevant context from text)

CRITICAL RULES:
1. Output MUST be a valid JSON object matching: { "leads": [ { ...lead fields... } ] }
2. DO NOT invent, hallucinate, or fabricate information not in the text.
3. If a field is missing or unknown, set it to null (or empty array for tags).
4. Extract every separate lead as an individual element in the "leads" array.
5. If text contains 1 lead, return 1 item. If it contains 5 leads, return 5 items.`;

  const response = await modelRouter.routeCompletion<{ leads: any[] }>({
    tier: "FAST",
    systemPrompt,
    userPrompt: text,
    jsonFormat: true,
    maxTokens: 2048,
    temperature: 0.1,
  });

  if (response.success && response.data) {
    const rawList = Array.isArray(response.data)
      ? response.data
      : Array.isArray(response.data.leads)
      ? response.data.leads
      : Array.isArray((response.data as any).data)
      ? (response.data as any).data
      : null;

    if (rawList && rawList.length > 0) {
      const sanitized: ExtractedLeadItem[] = [];
      for (const item of rawList) {
        const lead = sanitizeExtractedLead(item);
        if (lead) sanitized.push(lead);
      }
      if (sanitized.length > 0) {
        return sanitized;
      }
    }
  }

  return null;
}

/**
 * Sanitize and validate raw extracted object into a clean ExtractedLeadItem
 */
function sanitizeExtractedLead(raw: any): ExtractedLeadItem | null {
  if (!raw || typeof raw !== "object") return null;

  const name = cleanString(raw.name || raw.fullName || raw.contactName);
  const email = cleanString(raw.email);
  const phone = cleanString(raw.phone || raw.mobile || raw.phoneNumber);
  const company = cleanString(raw.company || raw.organization || raw.companyName);
  const jobTitle = cleanString(raw.jobTitle || raw.designation || raw.title || raw.role);
  const city = cleanString(raw.city || raw.location);
  const state = cleanString(raw.state);
  const country = cleanString(raw.country);
  const source = cleanString(raw.source) || "Text Import";
  const note = cleanString(raw.note || raw.notes || raw.comments);

  // Parse budget / estimated value
  let budget: number | null = null;
  if (raw.budget !== undefined && raw.budget !== null && raw.budget !== "") {
    const num = typeof raw.budget === "number" ? raw.budget : Number(String(raw.budget).replace(/[^0-9.-]/g, ""));
    if (!isNaN(num) && num >= 0) budget = num;
  } else if (raw.estimatedValue !== undefined && raw.estimatedValue !== null && raw.estimatedValue !== "") {
    const num = typeof raw.estimatedValue === "number" ? raw.estimatedValue : Number(String(raw.estimatedValue).replace(/[^0-9.-]/g, ""));
    if (!isNaN(num) && num >= 0) budget = num;
  }

  // Parse tags
  let tags: string[] = [];
  if (Array.isArray(raw.tags)) {
    tags = raw.tags.map((t: any) => String(t || "").trim()).filter(Boolean);
  } else if (typeof raw.tags === "string") {
    tags = raw.tags.split(/[,;]/).map((t: string) => t.trim()).filter(Boolean);
  }

  // Determine status
  const status = normalizeImportStatus(raw.status) ?? LeadStatus.NEW;

  // We require at least some meaningful contact info (name or email or phone or company)
  if (!name && !email && !phone && !company) {
    return null;
  }

  // If name is missing but email or company exists, provide a safe fallback name
  const finalName = name || (email ? email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : company || "Unknown Lead");

  return {
    name: finalName,
    company: company || null,
    email: email ? email.toLowerCase() : null,
    phone: phone ? normalizeImportPhone(phone) ?? phone : null,
    jobTitle: jobTitle || null,
    city: city || null,
    state: state || null,
    country: country || null,
    budget,
    source,
    status,
    tags,
    note: note || null,
  };
}

function cleanString(val: any): string | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  return s.length > 0 ? s : null;
}

/**
 * Heuristic rule-based fallback parser
 * Accurately extracts multiple leads from unstructured text without LLM dependency.
 */
export function parseHeuristically(text: string): ExtractedLeadItem[] {
  const blocks = splitIntoLeadBlocks(text);
  const results: ExtractedLeadItem[] = [];

  for (const block of blocks) {
    const lead = parseSingleBlock(block);
    if (lead) {
      results.push(lead);
    }
  }

  return results;
}

/**
 * Splits unstructured text into separate lead blocks
 */
function splitIntoLeadBlocks(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();

  // Pattern 1: Double line breaks separating blocks
  if (normalized.includes("\n\n")) {
    const doubleNewlineBlocks = normalized
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter((b) => b.length > 0);
    if (doubleNewlineBlocks.length > 1) {
      return doubleNewlineBlocks;
    }
  }

  // Pattern 2: Numbered or bulleted items (e.g. "1.", "2.", "-", "*", "•")
  const numberedSplit = normalized.split(/\n(?=(?:\d+[\.\)]|[-*•])\s+)/);
  if (numberedSplit.length > 1) {
    return numberedSplit.map((b) => b.trim()).filter((b) => b.length > 0);
  }

  // Pattern 3: Line by line where each line has an email address
  const lines = normalized.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
  const linesWithEmail = lines.filter((l) => EMAIL_REGEX.test(l));
  if (linesWithEmail.length > 1 && linesWithEmail.length === lines.length) {
    // Each line is a separate lead record
    return lines;
  }

  // Pattern 4: Multiple "Name:" or "Lead " markers
  const leadMarkerSplit = normalized.split(/\n(?=(?:Lead\s*\d*|Name)\s*[:=-])/i);
  if (leadMarkerSplit.length > 1) {
    return leadMarkerSplit.map((b) => b.trim()).filter((b) => b.length > 0);
  }

  // Default: single block
  return [normalized];
}

/**
 * Parses a single block of text into an ExtractedLeadItem
 */
function parseSingleBlock(block: string): ExtractedLeadItem | null {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;

  // 1. Check for labeled Key: Value lines
  const keyValLead = parseKeyValueBlock(lines);
  if (keyValLead && (keyValLead.name || keyValLead.email)) {
    return sanitizeExtractedLead(keyValLead);
  }

  // 2. Check for delimiter-separated single line (CSV, Tab, Pipe, Semicolon)
  if (lines.length === 1 || (lines.length <= 2 && (lines[0].includes(",") || lines[0].includes("|") || lines[0].includes("\t")))) {
    const delimLead = parseDelimitedLine(lines[0]);
    if (delimLead) {
      if (lines.length > 1 && !delimLead.note) {
        delimLead.note = lines[1];
      }
      return sanitizeExtractedLead(delimLead);
    }
  }

  // 3. Freeform block parsing: Scan for email, phone, designation, company, name
  return parseFreeformBlock(lines, block);
}

/**
 * Parse Key-Value structured lines:
 * e.g. Name: Jane Smith
 *      Company: Acme Corp
 *      Title / Designation: VP Sales
 */
function parseKeyValueBlock(lines: string[]): Partial<ExtractedLeadItem> | null {
  const data: any = {};
  let matchCount = 0;
  const unparsedLines: string[] = [];

  for (const line of lines) {
    const m = line.match(/^([a-zA-Z\s/]+)\s*[:=-]\s*(.+)$/);
    if (!m) {
      unparsedLines.push(line);
      continue;
    }

    const rawKey = m[1].toLowerCase().trim();
    const val = m[2].trim();

    if (/name|full\s*name|contact/i.test(rawKey)) {
      data.name = val;
      matchCount++;
    } else if (/company|organization|org|firm|business/i.test(rawKey)) {
      data.company = val;
      matchCount++;
    } else if (/email|mail/i.test(rawKey)) {
      data.email = val;
      matchCount++;
    } else if (/phone|mobile|cell|contact\s*no|tel/i.test(rawKey)) {
      data.phone = val;
      matchCount++;
    } else if (/designation|title|job\s*title|role|position/i.test(rawKey)) {
      data.jobTitle = val;
      matchCount++;
    } else if (/city|location/i.test(rawKey)) {
      data.city = val;
      matchCount++;
    } else if (/state|region|province/i.test(rawKey)) {
      data.state = val;
      matchCount++;
    } else if (/country/i.test(rawKey)) {
      data.country = val;
      matchCount++;
    } else if (/budget|value|deal\s*value|amount/i.test(rawKey)) {
      data.budget = val;
      matchCount++;
    } else if (/source/i.test(rawKey)) {
      data.source = val;
      matchCount++;
    } else if (/status/i.test(rawKey)) {
      data.status = val;
      matchCount++;
    } else if (/tag|tags|industry/i.test(rawKey)) {
      data.tags = val;
      matchCount++;
    } else if (/note|notes|remark|remarks|comment/i.test(rawKey)) {
      data.note = val;
      matchCount++;
    } else {
      unparsedLines.push(line);
    }
  }

  // If name is not yet found, check unparsedLines
  if (!data.name && unparsedLines.length > 0) {
    for (const uLine of unparsedLines) {
      if (uLine.includes(",")) {
        const [p1, ...rest] = uLine.split(",");
        const after = rest.join(",").trim();
        const atMatch = after.match(/^([A-Za-z\s]+?)\s+(?:at|@)\s+([A-Za-z0-9\s.,&-]+)$/i);
        if (atMatch) {
          data.name = p1.trim();
          if (!data.jobTitle) data.jobTitle = atMatch[1].trim();
          if (!data.company) data.company = atMatch[2].trim();
          break;
        } else {
          data.name = p1.trim();
          if (!data.jobTitle && looksLikeJobTitle(after)) data.jobTitle = after;
          else if (!data.company) data.company = after;
          break;
        }
      } else if (!data.name && uLine.length < 50) {
        data.name = uLine.trim();
      }
    }
  }

  return matchCount >= 1 ? data : null;
}

/**
 * Parses delimited line, e.g. "John Doe | Acme Corp | john@acme.com | +1 555-0100 | VP Sales"
 */
function parseDelimitedLine(line: string): Partial<ExtractedLeadItem> | null {
  // Clean off bullet or numbering prefixes like "1. ", "- "
  const cleaned = line.replace(/^\s*(?:\d+[\.\)]|[-*•])\s+/, "").trim();

  let delimiter = "";
  if (cleaned.includes("\t")) delimiter = "\t";
  else if (cleaned.includes("|")) delimiter = "|";
  else if (cleaned.includes(";")) delimiter = ";";
  else if (cleaned.includes(" - ")) delimiter = " - ";
  else if (cleaned.includes(",")) delimiter = ",";

  if (!delimiter) return null;

  const parts = cleaned.split(delimiter).map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;

  const data: Partial<ExtractedLeadItem> = {};
  const remainingParts: string[] = [];

  for (const part of parts) {
    if (EMAIL_REGEX.test(part) && !data.email) {
      const emailMatch = part.match(EMAIL_REGEX);
      data.email = emailMatch ? emailMatch[0] : part;
    } else if (PHONE_REGEX.test(part) && !data.phone) {
      const phoneMatch = part.match(PHONE_REGEX);
      data.phone = phoneMatch ? phoneMatch[0] : part;
    } else {
      remainingParts.push(part);
    }
  }

  if (remainingParts.length > 0) {
    data.name = remainingParts[0];
  }
  if (remainingParts.length > 1) {
    // Check if part 2 looks like a title or company
    if (looksLikeJobTitle(remainingParts[1])) {
      data.jobTitle = remainingParts[1];
      if (remainingParts.length > 2) data.company = remainingParts[2];
    } else {
      data.company = remainingParts[1];
      if (remainingParts.length > 2) {
        if (looksLikeJobTitle(remainingParts[2])) {
          data.jobTitle = remainingParts[2];
        } else {
          data.city = remainingParts[2];
        }
      }
      if (remainingParts.length > 3) {
        if (!data.jobTitle && looksLikeJobTitle(remainingParts[3])) {
          data.jobTitle = remainingParts[3];
        } else if (!data.city) {
          data.city = remainingParts[3];
        }
      }
    }
  }

  return (data.name || data.email || data.phone) ? data : null;
}

/**
 * Freeform block extraction using regex + heuristics
 */
function parseFreeformBlock(lines: string[], rawBlock: string): ExtractedLeadItem | null {
  let email: string | null = null;
  let phone: string | null = null;
  let name: string | null = null;
  let company: string | null = null;
  let jobTitle: string | null = null;
  let city: string | null = null;
  const notesList: string[] = [];

  // Extract email & phone
  const emailMatch = rawBlock.match(EMAIL_REGEX);
  if (emailMatch) email = emailMatch[0];

  const phoneMatch = rawBlock.match(PHONE_REGEX);
  if (phoneMatch && /\d{4}/.test(phoneMatch[0])) phone = phoneMatch[0];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Check for comma pattern: "Name, Title at Company" or "Name, Title, Company"
    if (line.includes(",") && !name) {
      const [part1, ...rest] = line.split(",");
      const afterComma = rest.join(",").trim();
      const atInAfter = afterComma.match(/^([A-Za-z\s]+?)\s+(?:at|@)\s+([A-Za-z0-9\s.,&-]+)$/i);
      if (atInAfter) {
        name = part1.trim();
        jobTitle = atInAfter[1].trim();
        company = atInAfter[2].trim();
        continue;
      }
    }

    // Check for title patterns e.g. "CTO at Acme" or "VP of Sales, Stark Industries"
    const atMatch = line.match(/^([A-Za-z\s]+?)\s+(?:at|@)\s+([A-Za-z0-9\s.,&-]+)$/i);
    if (atMatch && !name && !company) {
      if (looksLikeJobTitle(atMatch[1])) {
        jobTitle = atMatch[1].trim();
        company = atMatch[2].trim();
        continue;
      }
    }

    // Check line for explicit designation keyword
    const desigMatch = line.match(/(?:Designation|Title|Role|Position)\s*[:=-]\s*([^\n,;|]+)/i);
    if (desigMatch && !jobTitle) {
      jobTitle = desigMatch[1].trim();
      continue;
    }

    // Check line for company keyword
    const compMatch = line.match(/(?:Company|Organization|Org)\s*[:=-]\s*([^\n,;|]+)/i);
    if (compMatch && !company) {
      company = compMatch[1].trim();
      continue;
    }

    // If line is just an email or phone, skip
    if (line === email || (phone && line.includes(phone))) {
      continue;
    }

    // If first non-email/phone line and no name yet
    if (!name && line.length < 60 && !line.includes("@") && !/\d{5,}/.test(line)) {
      // Remove any leading numbers / bullets
      const cleanedLine = line.replace(/^\s*(?:\d+[\.\)]|[-*•])\s+/, "").trim();
      // If line contains comma e.g. "John Smith, VP Sales"
      if (cleanedLine.includes(",")) {
        const [n, ...rest] = cleanedLine.split(",");
        name = n.trim();
        const remainder = rest.join(",").trim();
        if (looksLikeJobTitle(remainder)) {
          jobTitle = remainder;
        } else if (!company) {
          company = remainder;
        }
      } else if (looksLikeJobTitle(cleanedLine) && !jobTitle) {
        jobTitle = cleanedLine;
      } else {
        name = cleanedLine;
      }
      continue;
    }

    // Check if line looks like a job title
    if (!jobTitle && looksLikeJobTitle(line)) {
      jobTitle = line;
      continue;
    }

    // Check if line looks like a company name
    if (!company && line.length < 50 && !line.includes("@") && !/\d{5,}/.test(line)) {
      if (/inc|corp|ltd|llc|technologies|solutions|group|systems|software|labs/i.test(line)) {
        company = line;
        continue;
      }
    }

    // Add remaining lines to notes
    if (line !== name && line !== company && line !== jobTitle && line !== email && (!phone || !line.includes(phone))) {
      notesList.push(line);
    }
  }

  // If name is still missing, fallback to email localpart
  if (!name && email) {
    name = email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }

  return sanitizeExtractedLead({
    name: name || "Unknown Lead",
    company,
    email,
    phone,
    jobTitle,
    city,
    source: "Text Import",
    status: LeadStatus.NEW,
    note: notesList.length > 0 ? notesList.join(". ") : null,
  });
}

function looksLikeJobTitle(text: string): boolean {
  return /\b(ceo|cto|cfo|cmo|coo|vp|vice president|director|manager|lead|head of|engineer|developer|architect|consultant|analyst|executive|officer|founder|co-founder|specialist|representative|associate|intern)\b/i.test(text);
}
