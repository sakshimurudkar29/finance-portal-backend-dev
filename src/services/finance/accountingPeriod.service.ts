import { AccountingPeriod, AccountingPeriodStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { recordLedgerAudit } from "./ledgerAudit.service";

export interface CreatePeriodInput {
  fiscalYearId: string;
  periodNumber: number;
  name: string;
  startDate: string | Date;
  endDate: string | Date;
}

export class AccountingPeriodService {
  static async getPeriods(
    organizationId: string,
    fiscalYearId?: string
  ): Promise<AccountingPeriod[]> {
    const where: Prisma.AccountingPeriodWhereInput = { organizationId };
    if (fiscalYearId) {
      where.fiscalYearId = fiscalYearId;
    }

    return prisma.accountingPeriod.findMany({
      where,
      orderBy: [{ fiscalYear: { startDate: "desc" } }, { periodNumber: "asc" }],
      include: {
        fiscalYear: {
          select: { id: true, name: true, startDate: true, endDate: true },
        },
        closedBy: { select: { id: true, name: true, email: true } },
        lockedBy: { select: { id: true, name: true, email: true } },
      },
    });
  }

  static async getPeriodById(
    organizationId: string,
    id: string
  ): Promise<AccountingPeriod> {
    const period = await prisma.accountingPeriod.findFirst({
      where: { id, organizationId },
      include: {
        fiscalYear: true,
        closedBy: { select: { id: true, name: true, email: true } },
        lockedBy: { select: { id: true, name: true, email: true } },
      },
    });

    if (!period) {
      throw AppError.notFound("Accounting Period not found.");
    }

    return period;
  }

  /**
   * Idempotently generates 12 calendar month periods for a fiscal year.
   * Derives period boundaries progressively from fiscalYear.startDate to fiscalYear.endDate.
   */
  static async generatePeriodsForFiscalYear(
    organizationId: string,
    fiscalYearId: string,
    actorUserId?: string
  ): Promise<{ periods: AccountingPeriod[]; count: number }> {
    const fy = await prisma.fiscalYear.findFirst({
      where: { id: fiscalYearId, organizationId },
      include: { periods: true },
    });

    if (!fy) {
      throw AppError.notFound("Fiscal Year not found or belongs to another organization.");
    }

    const periods = fy.periods || [];
    if (periods.length > 0) {
      return { periods, count: periods.length };
    }

    const monthNames = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];

    const periodsToCreate: Array<{
      organizationId: string;
      fiscalYearId: string;
      periodNumber: number;
      name: string;
      startDate: Date;
      endDate: Date;
      status: AccountingPeriodStatus;
    }> = [];

    const start = new Date(fy.startDate);
    const end = new Date(fy.endDate);

    let curYear = start.getUTCFullYear();
    let curMonth = start.getUTCMonth(); // 0-indexed

    for (let pNum = 1; pNum <= 12; pNum++) {
      const pStart = new Date(Date.UTC(curYear, curMonth, 1));
      // End of this month: 0th day of next month
      const pEnd = new Date(Date.UTC(curYear, curMonth + 1, 0));

      const monthStr = String(curMonth + 1).padStart(2, "0");
      const name = `${curYear}-M${monthStr} (${monthNames[curMonth]})`;

      periodsToCreate.push({
        organizationId,
        fiscalYearId,
        periodNumber: pNum,
        name,
        startDate: pStart,
        endDate: pEnd > end ? end : pEnd,
        status: AccountingPeriodStatus.OPEN,
      });

      curMonth++;
      if (curMonth > 11) {
        curMonth = 0;
        curYear++;
      }
    }

    // Insert within transaction
    const createdPeriods = await prisma.$transaction(
      periodsToCreate.map((p) =>
        prisma.accountingPeriod.create({
          data: p,
        })
      )
    );

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "PERIOD_GENERATED",
      entityType: "AccountingPeriod",
      entityId: fiscalYearId,
      metadata: {
        fiscalYearName: fy.name,
        periodsGenerated: createdPeriods.length,
      },
    });

    return { periods: createdPeriods, count: createdPeriods.length };
  }

  static async createPeriod(
    organizationId: string,
    input: CreatePeriodInput,
    actorUserId?: string
  ): Promise<AccountingPeriod> {
    const fy = await prisma.fiscalYear.findFirst({
      where: { id: input.fiscalYearId, organizationId },
    });

    if (!fy) {
      throw AppError.badRequest(
        "Fiscal Year not found or belongs to another organization."
      );
    }

    const start = new Date(input.startDate);
    const end = new Date(input.endDate);

    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw AppError.badRequest("Invalid startDate or endDate format.");
    }

    if (start >= end) {
      throw AppError.badRequest("Period startDate must be strictly before endDate.");
    }

    // Period must be within fiscal year boundaries
    if (start < fy.startDate || end > fy.endDate) {
      throw AppError.badRequest(
        `Period dates must fall within Fiscal Year boundaries (${fy.startDate.toISOString().slice(0, 10)} to ${fy.endDate.toISOString().slice(0, 10)}).`
      );
    }

    // Unique periodNumber within fiscal year
    const existing = await prisma.accountingPeriod.findUnique({
      where: {
        organizationId_fiscalYearId_periodNumber: {
          organizationId,
          fiscalYearId: input.fiscalYearId,
          periodNumber: input.periodNumber,
        },
      },
    });

    if (existing) {
      throw AppError.conflict(
        `Period number ${input.periodNumber} already exists in this Fiscal Year.`
      );
    }

    // Check for overlapping periods in same fiscal year
    const overlapping = await prisma.accountingPeriod.findFirst({
      where: {
        organizationId,
        fiscalYearId: input.fiscalYearId,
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
        `Period dates overlap with existing Period '${overlapping.name}' (${overlapping.startDate.toISOString().slice(0, 10)} to ${overlapping.endDate.toISOString().slice(0, 10)}).`
      );
    }

    const period = await prisma.accountingPeriod.create({
      data: {
        organizationId,
        fiscalYearId: input.fiscalYearId,
        periodNumber: input.periodNumber,
        name: input.name.trim(),
        startDate: start,
        endDate: end,
        status: AccountingPeriodStatus.OPEN,
      },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "PERIOD_GENERATED",
      entityType: "AccountingPeriod",
      entityId: period.id,
      metadata: {
        periodNumber: period.periodNumber,
        name: period.name,
      },
    });

    return period;
  }

  static async closePeriod(
    organizationId: string,
    id: string,
    actorUserId?: string
  ): Promise<AccountingPeriod> {
    const period = await prisma.accountingPeriod.findFirst({
      where: { id, organizationId },
    });

    if (!period) {
      throw AppError.notFound("Accounting Period not found.");
    }

    if (period.status === AccountingPeriodStatus.CLOSED) {
      throw AppError.badRequest("Period is already CLOSED.");
    }
    if (period.status === AccountingPeriodStatus.LOCKED) {
      throw AppError.badRequest("Period is LOCKED and permanently immutable.");
    }

    const updated = await prisma.accountingPeriod.update({
      where: { id },
      data: {
        status: AccountingPeriodStatus.CLOSED,
        closedAt: new Date(),
        closedById: actorUserId || null,
      },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "PERIOD_CLOSED",
      entityType: "AccountingPeriod",
      entityId: id,
      metadata: {
        periodName: period.name,
        periodNumber: period.periodNumber,
      },
    });

    return updated;
  }

  static async reopenPeriod(
    organizationId: string,
    id: string,
    actorUserId?: string
  ): Promise<AccountingPeriod> {
    const period = await prisma.accountingPeriod.findFirst({
      where: { id, organizationId },
    });

    if (!period) {
      throw AppError.notFound("Accounting Period not found.");
    }

    if (period.status === AccountingPeriodStatus.LOCKED) {
      throw AppError.badRequest("LOCKED accounting periods cannot be reopened.");
    }
    if (period.status === AccountingPeriodStatus.OPEN) {
      throw AppError.badRequest("Period is already OPEN.");
    }

    const updated = await prisma.accountingPeriod.update({
      where: { id },
      data: {
        status: AccountingPeriodStatus.OPEN,
        closedAt: null,
        closedById: null,
      },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "PERIOD_REOPENED",
      entityType: "AccountingPeriod",
      entityId: id,
      metadata: {
        periodName: period.name,
        periodNumber: period.periodNumber,
      },
    });

    return updated;
  }

  static async lockPeriod(
    organizationId: string,
    id: string,
    actorUserId?: string
  ): Promise<AccountingPeriod> {
    const period = await prisma.accountingPeriod.findFirst({
      where: { id, organizationId },
    });

    if (!period) {
      throw AppError.notFound("Accounting Period not found.");
    }

    if (period.status === AccountingPeriodStatus.LOCKED) {
      throw AppError.badRequest("Period is already LOCKED.");
    }
    if (period.status !== AccountingPeriodStatus.CLOSED) {
      throw AppError.badRequest("Period must be CLOSED before it can be LOCKED.");
    }

    const updated = await prisma.accountingPeriod.update({
      where: { id },
      data: {
        status: AccountingPeriodStatus.LOCKED,
        lockedAt: new Date(),
        lockedById: actorUserId || null,
      },
    });

    await recordLedgerAudit({
      organizationId,
      actorId: actorUserId,
      action: "PERIOD_CLOSED",
      entityType: "AccountingPeriod",
      entityId: id,
      metadata: {
        action: "PERIOD_LOCKED",
        periodName: period.name,
        periodNumber: period.periodNumber,
      },
    });

    return updated;
  }
}
