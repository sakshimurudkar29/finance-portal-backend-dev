import { LeadStatus } from "@prisma/client";

import { AppError } from "../../shared/error";
import { parseSpreadsheet, LeadCSVRow } from "../../utils/readCsv";
import { normalizeRow, NormalizedLeadRow } from "../../utils/leadImportHelper";
import {
  normalizeImportEmail,
  normalizeImportPhone,
  normalizeImportStatus,
} from "../../config/leadImportSchema";
import {
  resolveOrganizationCountryCode,
  normalizeEmail,
  normalizePhone,
} from "../../utils/identityNormalization";
import { CountryCode } from "libphonenumber-js";
import { extractLeadsFromUnstructuredFile } from "./aiExtraction.service";
import { detectFileType } from "./fileTypeDetector";
import { extractLeadsWithGrok } from "../ai/grokExtraction.service";
import { createLeadSchema } from "../../validators/lead.validator";
import {
  CsvValidationResult,
  FailedImportRow,
  LeadImportData,
  LeadImportMode,
  ParseImportFileOptions,
  ValidatedLeadRow,
} from "./types";
import { prisma } from "../../lib/prisma";

const MAX_IMPORT_ROWS = 5000;

export async function parseImportFile(
  file: Express.Multer.File,
  options?: ParseImportFileOptions
): Promise<{
  rows: LeadCSVRow[];
  normalizedRows: NormalizedLeadRow[];
}> {
  const detected = detectFileType(file.buffer, file.originalname, file.mimetype);
  const defaultSource =
    detected.type === "pdf"
      ? "PDF Import"
      : detected.type === "docx"
      ? "Word Import"
      : detected.type === "xlsx" || detected.type === "xls"
      ? "Excel Import"
      : "CSV Import";

  const rawMode = (options?.mode || process.env.LEAD_IMPORT_MODE || "parser").toLowerCase();
  const mode: LeadImportMode = rawMode === "automatic" ? "auto" : (rawMode as LeadImportMode);

  let rows: LeadCSVRow[] = [];

  if (mode === "ai") {
    rows = await extractLeadsWithGrok(file, detected.type, defaultSource);
    if (rows.length === 0) {
      throw AppError.badRequest(
        "Grok AI extraction completed but could not find any readable lead records in this document."
      );
    }
  } else if (mode === "auto") {
    let parserRows: LeadCSVRow[] = [];
    let parserError: any = null;

    try {
      if (["csv", "xlsx", "xls"].includes(detected.type)) {
        parserRows = await parseSpreadsheet(file.buffer, file.originalname, file.mimetype);
      } else {
        parserRows = await extractLeadsFromUnstructuredFile(file);
      }
    } catch (err: any) {
      parserError = err;
    }

    const usableParserRows = parserRows.filter(
      (r) => Boolean((r.name && r.name !== "Unknown Lead") && (r.email || r.phone))
    );

    if (!parserError && usableParserRows.length > 0) {
      rows = usableParserRows;
    } else {
      if (!process.env.XAI_API_KEY) {
        if (parserError) throw parserError;
        throw AppError.badRequest(
          "Parser found no readable lead records, and Grok AI extraction is unavailable because XAI_API_KEY is not configured."
        );
      }

      try {
        rows = await extractLeadsWithGrok(file, detected.type, defaultSource);
        if (rows.length === 0) {
          if (parserError) throw parserError;
          throw AppError.badRequest(
            "Both parser and Grok AI extraction were unable to retrieve valid lead records from this document."
          );
        }
      } catch (aiErr: any) {
        if (parserError && !(aiErr instanceof AppError)) throw parserError;
        throw aiErr;
      }
    }
  } else {
    if (["csv", "xlsx", "xls"].includes(detected.type)) {
      rows = await parseSpreadsheet(file.buffer, file.originalname, file.mimetype);
    } else {
      rows = await extractLeadsFromUnstructuredFile(file);
    }
  }

  if (rows.length === 0) {
    throw AppError.badRequest(
      "Spreadsheet file is empty or contains no data rows."
    );
  }

  if (rows.length > MAX_IMPORT_ROWS) {
    throw AppError.badRequest(
      `Maximum ${MAX_IMPORT_ROWS} rows are allowed per import.`
    );
  }

  return {
    rows,
    normalizedRows: rows.map(normalizeRow),
  };
}

interface ValidationContext {
  assignees: Set<string>;
  existingEmails: Set<string>;
  existingPhones: Set<string>;
  csvEmails: Set<string>;
  csvPhones: Set<string>;
  orgCountry: CountryCode;
}

async function buildValidationContext(
  organizationId: string,
  rows: NormalizedLeadRow[]
): Promise<ValidationContext> {
  let orgCountry: CountryCode = "IN";
  try {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { country: true },
    });
    orgCountry = resolveOrganizationCountryCode(org?.country);
  } catch {
  }

  const rawEmails = rows
    .map((row) => row.email)
    .filter((value): value is string => Boolean(value));

  const normalizedEmails = rawEmails
    .map((e) => normalizeEmail(e) ?? e.toLowerCase().trim())
    .filter((value): value is string => Boolean(value));

  const rawPhones = rows
    .map((row) => row.phone)
    .filter((value): value is string => Boolean(value));

  const normalizedPhones = rawPhones
    .map((p) => normalizePhone(p, orgCountry) ?? normalizeImportPhone(p) ?? p.trim())
    .filter((value): value is string => Boolean(value));

  const emailSearchList = Array.from(new Set([...rawEmails, ...normalizedEmails]));
  const phoneSearchList = Array.from(new Set([...rawPhones, ...normalizedPhones]));

  const orConditions: any[] = [];
  if (emailSearchList.length > 0) {
    orConditions.push({ email: { in: emailSearchList } });
    orConditions.push({ normalizedEmail: { in: emailSearchList } });
  }
  if (phoneSearchList.length > 0) {
    orConditions.push({ phone: { in: phoneSearchList } });
    orConditions.push({ normalizedPhone: { in: phoneSearchList } });
  }

  const [users, leads] = await Promise.all([
    prisma.user.findMany({
      where: { organizationId },
      select: { id: true },
    }),
    orConditions.length > 0
      ? prisma.lead.findMany({
          where: {
            organizationId,
            OR: orConditions,
          },
          select: {
            email: true,
            phone: true,
            normalizedEmail: true,
            normalizedPhone: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const existingEmails = new Set<string>();
  const existingPhones = new Set<string>();

  for (const lead of (leads as any[])) {
    if (lead.email) {
      existingEmails.add(lead.email.toLowerCase().trim());
      const ne = normalizeEmail(lead.email);
      if (ne) existingEmails.add(ne);
    }
    if (lead.normalizedEmail) {
      existingEmails.add(lead.normalizedEmail.toLowerCase().trim());
    }
    if (lead.phone) {
      existingPhones.add(lead.phone.trim());
      const np = normalizePhone(lead.phone, orgCountry) ?? normalizeImportPhone(lead.phone);
      if (np) existingPhones.add(np);
    }
    if (lead.normalizedPhone) {
      existingPhones.add(lead.normalizedPhone.trim());
      const np = normalizePhone(lead.normalizedPhone, orgCountry);
      if (np) existingPhones.add(np);
    }
  }

  return {
    assignees: new Set(users.map((user) => user.id)),
    existingEmails,
    existingPhones,
    csvEmails: new Set<string>(),
    csvPhones: new Set<string>(),
    orgCountry,
  };
}

function validateDuplicateEmail(
  email: string | null,
  context: ValidationContext
): string | null {
  if (!email) {
    return null;
  }

  const normalizedEmail = normalizeEmail(email) ?? email.toLowerCase().trim();
  if (!normalizedEmail) {
    return null;
  }

  if (context.csvEmails.has(normalizedEmail)) {
    return "Duplicate email found in spreadsheet.";
  }

  if (context.existingEmails.has(normalizedEmail) || context.existingEmails.has(email.toLowerCase().trim())) {
    return "Email already exists.";
  }

  context.csvEmails.add(normalizedEmail);
  return null;
}

function validateDuplicatePhone(
  phone: string | null,
  context: ValidationContext
): string | null {
  if (!phone) {
    return null;
  }

  const normalizedPhone =
    normalizePhone(phone, context.orgCountry) ??
    normalizeImportPhone(phone) ??
    phone.trim();

  if (!normalizedPhone) {
    return null;
  }

  if (context.csvPhones.has(normalizedPhone)) {
    return "Duplicate phone found in spreadsheet.";
  }

  if (context.existingPhones.has(normalizedPhone) || context.existingPhones.has(phone.trim())) {
    return "Phone already exists.";
  }

  context.csvPhones.add(normalizedPhone);
  return null;
}

function validateAssignee(
  assignedToId: string | null,
  context: ValidationContext
): string | null {
  if (!assignedToId) {
    return null;
  }

  if (!context.assignees.has(assignedToId)) {
    return "Assigned user does not belong to this organization.";
  }

  return null;
}

export async function validateRows(
  organizationId: string,
  rows: LeadCSVRow[],
  normalizedRows: NormalizedLeadRow[]
): Promise<CsvValidationResult> {
  const context = await buildValidationContext(
    organizationId,
    normalizedRows
  );

  const validRows: ValidatedLeadRow[] = [];
  const failedRows: FailedImportRow[] = [];

  for (let index = 0; index < normalizedRows.length; index++) {
    const normalizedRow = normalizedRows[index];
    const originalRow = rows[index];
    const csvRow = index + 2;

    const parsed = createLeadSchema.safeParse({
      ...normalizedRow,
      status: normalizeImportStatus(normalizedRow.status),
    });

    if (!parsed.success) {
      failedRows.push({
        row: csvRow,
        reason: parsed.error.errors
          .map((error) => error.message)
          .join(", "),
        data: originalRow,
      });
      continue;
    }

    const emailError = validateDuplicateEmail(
      normalizedRow.email,
      context
    );
    if (emailError) {
      failedRows.push({
        row: csvRow,
        reason: emailError,
        data: originalRow,
      });
      continue;
    }

    const phoneError = validateDuplicatePhone(
      normalizedRow.phone,
      context
    );
    if (phoneError) {
      failedRows.push({
        row: csvRow,
        reason: phoneError,
        data: originalRow,
      });
      continue;
    }

    const assigneeError = validateAssignee(
      normalizedRow.assignedToId,
      context
    );
    if (assigneeError) {
      failedRows.push({
        row: csvRow,
        reason: assigneeError,
        data: originalRow,
      });
      continue;
    }

    const normEmailVal = normalizedRow.email
      ? (normalizeEmail(normalizedRow.email) ?? normalizedRow.email.toLowerCase().trim())
      : null;
    const normPhoneVal = normalizedRow.phone
      ? (normalizePhone(normalizedRow.phone, context.orgCountry) ?? normalizeImportPhone(normalizedRow.phone) ?? normalizedRow.phone.trim())
      : null;

    const lead: LeadImportData = {
      name: normalizedRow.name!,
      email: normalizedRow.email ? normalizedRow.email.toLowerCase().trim() : null,
      normalizedEmail: normEmailVal,
      phone: normalizedRow.phone ?? null,
      normalizedPhone: normPhoneVal,
      company: normalizedRow.company ?? null,
      industry: normalizedRow.industry ?? null,
      companySize: normalizedRow.companySize ?? null,
      jobTitle: normalizedRow.jobTitle ?? null,
      city: normalizedRow.city ?? null,
      state: normalizedRow.state ?? null,
      country: normalizedRow.country ?? null,
      language: normalizedRow.language ?? null,
      pinCode: normalizedRow.pinCode ?? null,
      territory: normalizedRow.territory ?? null,
      product: normalizedRow.product ?? null,
      budget: normalizedRow.budget ?? null,
      source: normalizedRow.source ?? null,
      status: normalizeImportStatus(normalizedRow.status),
      assignedToId: normalizedRow.assignedToId ?? null,
      externalId: normalizedRow.externalId ?? null,
      customFields: normalizedRow.customFields,
    };

    validRows.push({
      csvRow,
      lead,
      tags: normalizedRow.tags,
      note: normalizedRow.note,
    });
  }

  return {
    validRows,
    failedRows,
    totalRows: rows.length,
  };
}
