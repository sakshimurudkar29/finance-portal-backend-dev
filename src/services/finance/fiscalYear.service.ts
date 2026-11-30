import { FiscalYear, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { recordLedgerAudit } from "./ledgerAudit.service";

export interface CreateFiscalYearInput {
  name: string; // e.g. "FY 2026-2027"
  startDate: string | Date;
  endDate: string | Date;
}

export class FiscalYearService {
  static async getFiscalYears(organizationId: string): Promise<FiscalYear[]> {
    return prisma.fiscalYear.findMany({
      where: { organizationId },
      orderBy: [{ startDate: "desc" }],
      include: {
        periods: {
          orderBy: { periodNumber: "asc" },
        },
      },
    });
  }

  static async getFiscalYearById(
    organizationId: string,
    id: string
  ): Promise<FiscalYear> {
    const fy = await prisma.fiscalYear.findFirst({
      where: { id, organizationId },
      include: {
        periods: {
          orderBy: { periodNumber: "asc" },
        },
      },
    });

    if (!fy) {
      throw AppError.notFound("Fiscal Year not found.");
    }

    return fy;
  }

  static async createFiscalYear(
    organizationId: string,
    input: CreateFiscalYearInput,
    actorUserId?: string
  ): Promise<FiscalYear> {
    const start = new Date(input.startDate);
    const end = new Date(input.endDate);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw AppError.badRequest("Invalid startDate or endDate format.");
    }

    if (start >= end) {
      throw AppError.badRequest("Fiscal Year startDate must be strictly before endDate.");
    }

    // 1. Check unique name in organization
    const existingName = await prisma.fiscalYear.findUnique({
      where: {
        organizationId_name: {
          organizationId,
          name: input.name.trim(),
        },
      },
    });

    if (existingName) {
      throw AppError.conflict(
        `Fiscal Year with name '${input.name}' already exists in this organization.`
      );
    }

    // 2. Prevent overlapping fiscal years within organization
    const overlapping = await prisma.fiscalYear.findFirst({
      where: {
        organizationId,
        OR: [
          {
            startDate: { lte: end },
            endDate: { gte: start },
          },
        ],
      },
    });

    if (overlapping) {
      throw AppError.conflict(
        `Fiscal Year dates overlap with existing Fiscal Year '${overlapping.name}' (${overlapping.startDate.toISOString().slice(0, 10)} to ${overlapping.endDate.toISOString().slice(0, 10)}).`
      );
    }

    const fy = await prisma.fiscalYear.create({
      data: {
        organizationId,
        name: input.name.trim(),
        startDate: start,
        endDate: end,
        isClosed: false,
      },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "FISCAL_YEAR_CREATED",
      entityType: "FiscalYear",
      entityId: fy.id,
      metadata: {
        name: fy.name,
        startDate: fy.startDate,
        endDate: fy.endDate,
      },
    });

    return fy;
  }

  static async closeFiscalYear(
    organizationId: string,
    id: string,
    actorUserId?: string
  ): Promise<FiscalYear> {
    const fy = await prisma.fiscalYear.findFirst({
      where: { id, organizationId },
      include: { periods: true },
    });

    if (!fy) {
      throw AppError.notFound("Fiscal Year not found.");
    }

    if (fy.isClosed) {
      throw AppError.badRequest("Fiscal Year is already closed.");
    }

    // Ensure all periods are closed or locked before closing the fiscal year
    const openPeriods = fy.periods.filter((p) => p.status === "OPEN");
    if (openPeriods.length > 0) {
      throw AppError.badRequest(
        `Cannot close Fiscal Year while ${openPeriods.length} accounting period(s) remain OPEN. Please close all periods first.`
      );
    }

    const updated = await prisma.fiscalYear.update({
      where: { id },
      data: { isClosed: true },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "PERIOD_CLOSED",
      entityType: "FiscalYear",
      entityId: id,
      metadata: {
        name: fy.name,
        action: "FISCAL_YEAR_CLOSED",
      },
    });

    return updated;
  }
}
