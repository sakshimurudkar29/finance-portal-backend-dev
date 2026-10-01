import { LeadStatus } from "@prisma/client";

import { AppError } from "../../shared/error";

import {
  parseCSV,
  LeadCSVRow,
} from "../../utils/readCsv";

import {
  normalizeRow,
  NormalizedLeadRow,
} from "../../utils/leadImportHelper";

import { extractLeadsFromUnstructuredFile } from "./aiExtraction.service";

import { createLeadSchema } from "../../validators/lead.validator";

import {
  CsvValidationResult,
  FailedImportRow,
  LeadImportData,
  ValidatedLeadRow,
} from "./types";

import { prisma } from "../../lib/prisma";

/**
 * Maximum rows allowed in a single import.
 */
const MAX_IMPORT_ROWS = 5000;

/**
 * Convert arbitrary status into a valid LeadStatus.
 */
function normalizeStatus(
  status?: string
): LeadStatus {
  if (!status) {
    return LeadStatus.NEW;
  }

  const value = status
    .trim()
    .toUpperCase();

  return Object.values(LeadStatus).includes(
    value as LeadStatus
  )
    ? (value as LeadStatus)
    : LeadStatus.NEW;
}

/**
 * Parse uploaded CSV.
 *
 * Parsing only.
 * No business validation.
 */
export async function parseImportFile(
  file: Express.Multer.File
): Promise<{
  rows: LeadCSVRow[];
  normalizedRows: NormalizedLeadRow[];
}> {
  const extension = file.originalname.split(".").pop()?.toLowerCase();
  let rows: LeadCSVRow[] = [];

  if (extension === "csv") {
    rows = await parseCSV(file.buffer);
  } else if (["pdf", "ppt", "pptx"].includes(extension || "")) {
    rows = await extractLeadsFromUnstructuredFile(file);
  } else {
    throw AppError.badRequest("Unsupported file type.");
  }

  if (rows.length === 0) {
    throw AppError.badRequest(
      "CSV file is empty."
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

/**
 * Shared validation context.
 */
interface ValidationContext {
  assignees: Set<string>;

  existingEmails: Set<string>;

  existingPhones: Set<string>;

  csvEmails: Set<string>;

  csvPhones: Set<string>;
}

/**
 * Loads only data required for validation.
 */
async function buildValidationContext(
  organizationId: string,
  rows: NormalizedLeadRow[]
): Promise<ValidationContext> {
  const emails = rows
    .map((row) => row.email)
    .filter(
      (value): value is string =>
        Boolean(value)
    );

  const phones = rows
    .map((row) => row.phone)
    .filter(
      (value): value is string =>
        Boolean(value)
    );

  const [users, leads] =
    await Promise.all([
      prisma.user.findMany({
        where: {
          organizationId,
        },
        select: {
          id: true,
        },
      }),

      prisma.lead.findMany({
        where: {
          organizationId,

          OR: [
            {
              email: {
                in: emails,
              },
            },
            {
              phone: {
                in: phones,
              },
            },
          ],
        },

        select: {
          email: true,
          phone: true,
        },
      }),
    ]);

  return {
    assignees: new Set(
      users.map((user) => user.id)
    ),

    existingEmails: new Set(
      leads
        .map((lead) =>
          lead.email?.toLowerCase()
        )
        .filter(
          (value): value is string =>
            Boolean(value)
        )
    ),

    existingPhones: new Set(
      leads
        .map((lead) => lead.phone)
        .filter(
          (value): value is string =>
            Boolean(value)
        )
    ),

    csvEmails: new Set(),

    csvPhones: new Set(),
  };
}

//part 2

/**
 * -------------------------------------------------------
 * Duplicate Email Validation
 * -------------------------------------------------------
 */
function validateDuplicateEmail(
  email: string | null,
  context: ValidationContext
): string | null {
  if (!email) {
    return null;
  }

  const normalizedEmail =
    email.toLowerCase();

  if (
    context.csvEmails.has(
      normalizedEmail
    )
  ) {
    return "Duplicate email found in CSV.";
  }

  if (
    context.existingEmails.has(
      normalizedEmail
    )
  ) {
    return "Email already exists.";
  }

  context.csvEmails.add(
    normalizedEmail
  );

  return null;
}

/**
 * -------------------------------------------------------
 * Duplicate Phone Validation
 * -------------------------------------------------------
 */
function validateDuplicatePhone(
  phone: string | null,
  context: ValidationContext
): string | null {
  if (!phone) {
    return null;
  }

  if (
    context.csvPhones.has(phone)
  ) {
    return "Duplicate phone found in CSV.";
  }

  if (
    context.existingPhones.has(phone)
  ) {
    return "Phone already exists.";
  }

  context.csvPhones.add(phone);

  return null;
}

/**
 * -------------------------------------------------------
 * Assignee Validation
 * -------------------------------------------------------
 */
function validateAssignee(
  assignedToId: string | null,
  context: ValidationContext
): string | null {
  if (!assignedToId) {
    return null;
  }

  if (
    !context.assignees.has(
      assignedToId
    )
  ) {
    return "Assigned user does not belong to this organization.";
  }

  return null;
}

/**
 * -------------------------------------------------------
 * Validate Parsed CSV
 *
 * Produces:
 *
 * - validRows
 * - failedRows
 *
 * No database writes occur here.
 * -------------------------------------------------------
 */
export async function validateRows(
  organizationId: string,
  rows: LeadCSVRow[],
  normalizedRows: NormalizedLeadRow[]
): Promise<CsvValidationResult> {
  const context =
    await buildValidationContext(
      organizationId,
      normalizedRows
    );

  const validRows: ValidatedLeadRow[] =
    [];

  const failedRows: FailedImportRow[] =
    [];

  for (
    let index = 0;
    index < normalizedRows.length;
    index++
  ) {
    const normalizedRow =
      normalizedRows[index];

    const originalRow =
      rows[index];

    const csvRow =
      index + 2;

    /**
     * ----------------------------------
     * Zod Validation
     * ----------------------------------
     */
    const parsed =
      createLeadSchema.safeParse({
        ...normalizedRow,

        status:
          normalizeStatus(
            normalizedRow.status
          ),
      });

    if (!parsed.success) {
      failedRows.push({
        row: csvRow,

        reason:
          parsed.error.errors
            .map(
              (error) =>
                error.message
            )
            .join(", "),

        data: originalRow,
      });

      continue;
    }

    /**
     * ----------------------------------
     * Email Validation
     * ----------------------------------
     */
    const emailError =
      validateDuplicateEmail(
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

    /**
     * ----------------------------------
     * Phone Validation
     * ----------------------------------
     */
    const phoneError =
      validateDuplicatePhone(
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

    /**
     * ----------------------------------
     * Assignee Validation
     * ----------------------------------
     */
    const assigneeError =
      validateAssignee(
        normalizedRow.assignedToId,
        context
      );

    if (assigneeError) {
      failedRows.push({
        row: csvRow,
        reason:
          assigneeError,
        data: originalRow,
      });

      continue;
    }

    /**
     * ----------------------------------
     * Valid Row
     * ----------------------------------
     */
    const lead: LeadImportData = {
      name:
        normalizedRow.name!,

      email:
        normalizedRow.email,

      phone:
        normalizedRow.phone,

      company:
        normalizedRow.company,

      city:
        normalizedRow.city,

      source:
        normalizedRow.source,

      status:
        normalizeStatus(
          normalizedRow.status
        ),

      assignedToId:
        normalizedRow.assignedToId,

      customFields:
        normalizedRow.customFields,
    };

    validRows.push({
      csvRow,

      lead,

      tags:
        normalizedRow.tags,

      note:
        normalizedRow.note,
    });
  }

  return {
    validRows,

    failedRows,

    totalRows:
      rows.length,
  };
}