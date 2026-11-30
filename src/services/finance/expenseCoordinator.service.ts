import { prisma } from "../../lib/prisma";
import crypto from "crypto";
import {
  Expense,
  FinanceExpense,
  FinanceExpenseCategory,
  FinanceExpenseStatus,
  Prisma,
} from "@prisma/client";
import { AppError } from "../../shared/error";
import { toMoney, serializeMoney } from "../../shared/utils/money";
import { scrubSensitiveMetadata } from "../../shared/utils/metadataScrubber";

export interface ActorContext {
  userId: string;
  organizationId: string;
  role?: string;
  permissions?: string[];
  canApprove?: boolean;
}

export interface CreateExpenseInput {
  category: FinanceExpenseCategory;
  amount: number;
  description?: string;
  expenseDate: Date | string;
}

export interface UpdateExpenseInput {
  category?: FinanceExpenseCategory;
  amount?: number;
  description?: string;
  expenseDate?: Date | string;
}

export interface RejectExpenseInput {
  reason: string;
}

export interface ReimburseExpenseInput {
  method?: string;
  reference?: string;
  notes?: string;
}

export interface ReverseExpenseInput {
  reason: string;
}

export interface ReconciledPnLExpensesResult {
  totalExpenses: number;
  externalExpensesTotal: number;
  internalExpensesTotal: number;
  flaggedDuplicates: Array<{
    externalExpenseId: string;
    financeExpenseId: string;
    amount: number;
    differenceDays: number;
    reason: string;
  }>;
  potentialDuplicateAmount: number;
  adjustedExpensesIfDuplicatesExcluded: number;
  internalExpensesCount: number;
  externalExpensesCount: number;
  validInternalExpenses: any[];
  externalExpenses: any[];
}

/**
 * Retrieves audit history events for an expense, inspecting immutable AuditLog records.
 */
export async function getExpenseAuditHistory(
  expenseId: string,
  organizationId: string,
  txClient?: Prisma.TransactionClient
): Promise<any[]> {
  const tx = txClient || prisma;
  if (!tx || typeof (tx as any).auditLog?.findMany !== "function") {
    return [];
  }

  const logs = await (tx as any).auditLog.findMany({
    where: {
      organizationId,
      action: {
        in: [
          "EXPENSE_CREATED",
          "EXPENSE_UPDATED",
          "EXPENSE_APPROVED",
          "EXPENSE_REJECTED",
          "EXPENSE_REIMBURSED",
          "EXPENSE_REVERSED",
        ],
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return (logs || []).filter((l: any) => {
    const meta = l.metadata as Record<string, any> | null;
    return meta && meta.expenseId === expenseId;
  });
}

/**
 * Checks whether an expense has an active rejection or reversal in its immutable audit log.
 */
export async function isExpenseRejectedOrReversed(
  expenseId: string,
  organizationId: string,
  txClient?: Prisma.TransactionClient
): Promise<{ isRejected: boolean; isReversed: boolean; rejectionReason?: string; reversalReason?: string }> {
  const history = await getExpenseAuditHistory(expenseId, organizationId, txClient);
  let isRejected = false;
  let isReversed = false;
  let rejectionReason: string | undefined;
  let reversalReason: string | undefined;

  for (const entry of history) {
    if (entry.action === "EXPENSE_REJECTED") {
      isRejected = true;
      rejectionReason = entry.metadata?.reason;
    }
    if (entry.action === "EXPENSE_REVERSED") {
      isReversed = true;
      reversalReason = entry.metadata?.reason;
    }
  }

  return { isRejected, isReversed, rejectionReason, reversalReason };
}

/**
 * Creates a new internal FinanceExpense with idempotency / duplicate submission protection
 * and logs an immutable EXPENSE_CREATED event.
 */
export async function createExpense(
  input: CreateExpenseInput,
  actor: ActorContext,
  externalTx?: Prisma.TransactionClient
): Promise<FinanceExpense> {
  if (typeof input.amount !== "number" || !Number.isFinite(input.amount) || input.amount <= 0) {
    throw AppError.badRequest("Expense amount must be a positive number.");
  }

  const executeInTx = async (tx: Prisma.TransactionClient): Promise<FinanceExpense> => {
    // 1. Duplicate detection: check if identical submission was made within the last 60 seconds
    const parsedDate = new Date(input.expenseDate);
    const sixtySecondsAgo = new Date(Date.now() - 60 * 1000);

    if (typeof (tx as any).financeExpense?.findMany === "function") {
      const recentDuplicates = await (tx as any).financeExpense.findMany({
        where: {
          organizationId: actor.organizationId,
          submittedById: actor.userId,
          category: input.category,
          amount: input.amount,
          createdAt: { gte: sixtySecondsAgo },
        },
      });

      if (Array.isArray(recentDuplicates) && recentDuplicates.length > 0) {
        throw AppError.badRequest(
          "Duplicate expense submission detected. An identical expense claim was recently created."
        );
      }
    }

    // 2. Create the FinanceExpense record with initial status PENDING
    const expense = await (tx as any).financeExpense.create({
      data: {
        organizationId: actor.organizationId,
        submittedById: actor.userId,
        category: input.category,
        amount: input.amount,
        description: input.description,
        expenseDate: parsedDate,
        status: FinanceExpenseStatus.PENDING,
      },
    });

    // 3. Emit immutable AuditLog record
    if (typeof (tx as any).auditLog?.create === "function") {
      await (tx as any).auditLog.create({
        data: {
          userId: actor.userId,
          organizationId: actor.organizationId,
          action: "EXPENSE_CREATED",
          metadata: scrubSensitiveMetadata({
            expenseId: expense.id,
            amount: expense.amount,
            category: expense.category,
            expenseDate: parsedDate.toISOString(),
            submittedById: actor.userId,
            description: input.description,
          }),
        },
      });
    }

    return expense;
  };

  if (externalTx) return executeInTx(externalTx);
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Updates a pending expense claim with author isolation and immutable audit log.
 */
export async function updateExpense(
  expenseId: string,
  input: UpdateExpenseInput,
  actor: ActorContext,
  externalTx?: Prisma.TransactionClient
): Promise<FinanceExpense> {
  const executeInTx = async (tx: Prisma.TransactionClient): Promise<FinanceExpense> => {
    const existing = await (tx as any).financeExpense.findFirst({
      where: {
        id: expenseId,
        organizationId: actor.organizationId,
      },
    });

    if (!existing) {
      throw AppError.notFound("Expense not found");
    }

    // Status check: Only PENDING claims can be modified
    if (existing.status !== FinanceExpenseStatus.PENDING) {
      throw AppError.badRequest(
        "Cannot modify an expense that has already been approved or reimbursed"
      );
    }

    // Rejection check: Cannot modify rejected claims
    const { isRejected, isReversed } = await isExpenseRejectedOrReversed(
      existing.id,
      actor.organizationId,
      tx
    );
    if (isRejected) {
      throw AppError.badRequest("Cannot modify a rejected expense claim");
    }
    if (isReversed) {
      throw AppError.badRequest("Cannot modify a reversed expense claim");
    }

    // Author isolation: Only the original submitter or a manager with approve permissions can update
    if (existing.submittedById !== actor.userId && !actor.canApprove) {
      throw AppError.forbidden(
        "You do not have permission to modify another user's expense claim"
      );
    }

    if (input.amount !== undefined && (typeof input.amount !== "number" || !Number.isFinite(input.amount) || input.amount <= 0)) {
      throw AppError.badRequest("Expense amount must be a positive number.");
    }

    const updated = await (tx as any).financeExpense.update({
      where: { id: existing.id },
      data: {
        ...(input.category && { category: input.category }),
        ...(input.amount !== undefined && { amount: input.amount }),
        ...(input.description !== undefined && { description: input.description }),
        ...(input.expenseDate && { expenseDate: new Date(input.expenseDate) }),
      },
    });

    // Record immutable audit entry
    if (typeof (tx as any).auditLog?.create === "function") {
      await (tx as any).auditLog.create({
        data: {
          userId: actor.userId,
          organizationId: actor.organizationId,
          action: "EXPENSE_UPDATED",
          metadata: scrubSensitiveMetadata({
            expenseId: existing.id,
            previousValues: {
              amount: existing.amount,
              category: existing.category,
              description: existing.description,
              expenseDate: existing.expenseDate?.toISOString(),
            },
            newValues: input,
            updatedBy: actor.userId,
          }),
        },
      });
    }

    return updated;
  };

  if (externalTx) return executeInTx(externalTx);
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Approves a pending expense claim.
 * Validates that current status is PENDING and not rejected.
 */
export async function approveExpense(
  expenseId: string,
  actor: ActorContext,
  externalTx?: Prisma.TransactionClient
): Promise<FinanceExpense> {
  const executeInTx = async (tx: Prisma.TransactionClient): Promise<FinanceExpense> => {
    const existing = await (tx as any).financeExpense.findFirst({
      where: {
        id: expenseId,
        organizationId: actor.organizationId,
      },
    });

    if (!existing) {
      throw AppError.notFound("Expense not found");
    }

    // Lifecycle check
    if (existing.status === FinanceExpenseStatus.APPROVED) {
      // Idempotent return
      return existing;
    }

    if (existing.status === FinanceExpenseStatus.REIMBURSED) {
      throw AppError.badRequest("Cannot approve an expense that has already been reimbursed");
    }

    const { isRejected, isReversed } = await isExpenseRejectedOrReversed(
      existing.id,
      actor.organizationId,
      tx
    );
    if (isRejected) {
      throw AppError.badRequest("Cannot approve a rejected expense claim");
    }
    if (isReversed) {
      throw AppError.badRequest("Cannot approve a reversed expense claim");
    }

    if (existing.status !== FinanceExpenseStatus.PENDING) {
      throw AppError.badRequest(
        `Cannot approve expense with status ${existing.status}. Only PENDING claims can be approved.`
      );
    }

    const updated = await (tx as any).financeExpense.update({
      where: { id: existing.id },
      data: { status: FinanceExpenseStatus.APPROVED },
    });

    if (typeof (tx as any).auditLog?.create === "function") {
      await (tx as any).auditLog.create({
        data: {
          userId: actor.userId,
          organizationId: actor.organizationId,
          action: "EXPENSE_APPROVED",
          metadata: scrubSensitiveMetadata({
            expenseId: existing.id,
            amount: existing.amount,
            category: existing.category,
            approvedBy: actor.userId,
            approvedAt: new Date().toISOString(),
          }),
        },
      });
    }

    return updated;
  };

  if (externalTx) return executeInTx(externalTx);
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Rejects an expense claim with a required reason.
 * In accordance with approved scope:
 * - Preserves original records (never deletes).
 * - Does not misuse existing FinanceExpenseStatus enum (which lacks REJECTED).
 * - Records immutable EXPENSE_REJECTED in AuditLog with reason, submitter, actor, and timestamp.
 * - Documents that schema migration for REJECTED status enum is deferred.
 */
export async function rejectExpense(
  expenseId: string,
  input: RejectExpenseInput,
  actor: ActorContext,
  externalTx?: Prisma.TransactionClient
): Promise<{ success: boolean; message: string; expense: FinanceExpense; auditLogged: boolean }> {
  if (!input.reason || !input.reason.trim()) {
    throw AppError.badRequest("Rejection reason is required.");
  }

  const executeInTx = async (tx: Prisma.TransactionClient) => {
    const existing = await (tx as any).financeExpense.findFirst({
      where: {
        id: expenseId,
        organizationId: actor.organizationId,
      },
    });

    if (!existing) {
      throw AppError.notFound("Expense not found");
    }

    if (existing.status === FinanceExpenseStatus.REIMBURSED) {
      throw AppError.badRequest("Cannot reject an expense that has already been reimbursed");
    }

    const { isRejected } = await isExpenseRejectedOrReversed(existing.id, actor.organizationId, tx);
    if (isRejected) {
      return {
        success: true,
        message: "Expense claim was already rejected.",
        expense: existing,
        auditLogged: true,
      };
    }

    // Emit immutable EXPENSE_REJECTED audit log
    if (typeof (tx as any).auditLog?.create === "function") {
      await (tx as any).auditLog.create({
        data: {
          userId: actor.userId,
          organizationId: actor.organizationId,
          action: "EXPENSE_REJECTED",
          metadata: scrubSensitiveMetadata({
            expenseId: existing.id,
            reason: input.reason.trim(),
            submitterId: existing.submittedById,
            actorId: actor.userId,
            amount: existing.amount,
            category: existing.category,
            rejectedAt: new Date().toISOString(),
            schemaStatusMutationDeferred: true,
          }),
        },
      });
    }

    return {
      success: true,
      message: "Expense claim rejected successfully.",
      expense: existing,
      auditLogged: true,
    };
  };

  if (externalTx) return executeInTx(externalTx);
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Reimburses an expense claim.
 * Enforces that expense must be APPROVED first and not rejected or reversed.
 */
export async function reimburseExpense(
  expenseId: string,
  input: ReimburseExpenseInput,
  actor: ActorContext,
  externalTx?: Prisma.TransactionClient
): Promise<FinanceExpense> {
  const executeInTx = async (tx: Prisma.TransactionClient): Promise<FinanceExpense> => {
    const existing = await (tx as any).financeExpense.findFirst({
      where: {
        id: expenseId,
        organizationId: actor.organizationId,
      },
    });

    if (!existing) {
      throw AppError.notFound("Expense not found");
    }

    // Idempotency check: already reimbursed
    if (existing.status === FinanceExpenseStatus.REIMBURSED) {
      return existing;
    }

    // Rejection & Reversal check
    const { isRejected, isReversed } = await isExpenseRejectedOrReversed(
      existing.id,
      actor.organizationId,
      tx
    );
    if (isRejected) {
      throw AppError.badRequest("Cannot reimburse a rejected expense claim");
    }
    if (isReversed) {
      throw AppError.badRequest("Cannot reimburse a reversed expense claim");
    }

    // Lifecycle check: MUST be APPROVED
    if (existing.status !== FinanceExpenseStatus.APPROVED) {
      throw AppError.badRequest(
        `Cannot reimburse an expense with status ${existing.status}. Expense must be approved before reimbursement.`
      );
    }

    const updated = await (tx as any).financeExpense.update({
      where: { id: existing.id },
      data: { status: FinanceExpenseStatus.REIMBURSED },
    });

    if (typeof (tx as any).auditLog?.create === "function") {
      await (tx as any).auditLog.create({
        data: {
          userId: actor.userId,
          organizationId: actor.organizationId,
          action: "EXPENSE_REIMBURSED",
          metadata: scrubSensitiveMetadata({
            expenseId: existing.id,
            amount: existing.amount,
            reimbursedBy: actor.userId,
            reimbursedAt: new Date().toISOString(),
            method: input.method || "BANK_TRANSFER",
            reference: input.reference || null,
            notes: input.notes || null,
          }),
        },
      });
    }

    return updated;
  };

  if (externalTx) return executeInTx(externalTx);
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Reverses an approved or reimbursed expense claim.
 * In accordance with approved scope:
 * - Preserves original records (never deletes or mutates historical numbers).
 * - Records reversal intent, reason, and actor in AuditLog (EXPENSE_REVERSED).
 * - Documents that proper general ledger double-entry reversals require a ledger schema.
 */
export async function reverseExpense(
  expenseId: string,
  input: ReverseExpenseInput,
  actor: ActorContext,
  externalTx?: Prisma.TransactionClient
): Promise<{ success: boolean; message: string; expense: FinanceExpense; reversalAuditLogged: boolean }> {
  if (!input.reason || !input.reason.trim()) {
    throw AppError.badRequest("Reversal reason is required.");
  }

  const executeInTx = async (tx: Prisma.TransactionClient) => {
    const existing = await (tx as any).financeExpense.findFirst({
      where: {
        id: expenseId,
        organizationId: actor.organizationId,
      },
    });

    if (!existing) {
      throw AppError.notFound("Expense not found");
    }

    if (existing.status === FinanceExpenseStatus.PENDING) {
      throw AppError.badRequest(
        "Cannot reverse a pending expense claim that has not been approved or reimbursed."
      );
    }

    const { isRejected, isReversed } = await isExpenseRejectedOrReversed(existing.id, actor.organizationId, tx);
    if (isRejected) {
      throw AppError.badRequest("Cannot reverse a rejected expense claim.");
    }
    if (isReversed) {
      return {
        success: true,
        message: "Expense reversal was already recorded.",
        expense: existing,
        reversalAuditLogged: true,
      };
    }

    // Emit immutable EXPENSE_REVERSED audit log
    if (typeof (tx as any).auditLog?.create === "function") {
      await (tx as any).auditLog.create({
        data: {
          userId: actor.userId,
          organizationId: actor.organizationId,
          action: "EXPENSE_REVERSED",
          metadata: scrubSensitiveMetadata({
            expenseId: existing.id,
            reason: input.reason.trim(),
            reversedBy: actor.userId,
            reversedAt: new Date().toISOString(),
            originalStatus: existing.status,
            originalAmount: existing.amount,
            category: existing.category,
            ledgerReversalDeferred: true,
          }),
        },
      });
    }

    return {
      success: true,
      message: "Expense reversal recorded successfully.",
      expense: existing,
      reversalAuditLogged: true,
    };
  };

  if (externalTx) return executeInTx(externalTx);
  if (typeof (prisma as any).$transaction === "function") {
    return prisma.$transaction(executeInTx);
  }
  return executeInTx(prisma as any);
}

/**
 * Reconciles P&L expenses across external feeds and internal portal claims.
 * Excludes PENDING, REJECTED, and REVERSED internal claims.
 * Identifies and flags uncertain duplicate matches within 3 days and matching amounts.
 */
export async function reconcilePnLExpenses(
  organizationId: string,
  txClient?: Prisma.TransactionClient
): Promise<ReconciledPnLExpensesResult> {
  const tx = txClient || prisma;

  // 1. External expenses (accounting feeds / uploaded CSVs)
  const externalExpenses = typeof (tx as any).expense?.findMany === "function"
    ? ((await (tx as any).expense.findMany({ where: { organizationId } })) || [])
    : [];

  // 2. Internal portal claims: only APPROVED or REIMBURSED
  const internalExpenses = typeof (tx as any).financeExpense?.findMany === "function"
    ? ((await (tx as any).financeExpense.findMany({
        where: {
          organizationId,
          status: { in: [FinanceExpenseStatus.APPROVED, FinanceExpenseStatus.REIMBURSED] },
        },
      })) || [])
    : [];

  // 3. Exclude claims with active REJECTED or REVERSED audit logs
  const auditLogs = typeof (tx as any).auditLog?.findMany === "function"
    ? ((await (tx as any).auditLog.findMany({
        where: {
          organizationId,
          action: { in: ["EXPENSE_REJECTED", "EXPENSE_REVERSED"] },
        },
      })) || [])
    : [];

  const excludedExpenseIds = new Set<string>();
  for (const log of auditLogs) {
    const meta = log.metadata as Record<string, any> | null;
    if (meta && meta.expenseId) {
      excludedExpenseIds.add(meta.expenseId);
    }
  }

  const validInternalExpenses = internalExpenses.filter(
    (e: any) => !excludedExpenseIds.has(e.id)
  );

  // 4. Cross-check for uncertain matches between external and internal expenses
  const flaggedDuplicates: Array<{
    externalExpenseId: string;
    financeExpenseId: string;
    amount: number;
    differenceDays: number;
    reason: string;
  }> = [];

  for (const ext of externalExpenses) {
    const extTime = ext.date ? new Date(ext.date).getTime() : 0;
    for (const intExp of validInternalExpenses) {
      if (Math.abs(Number(ext.amount) - Number(intExp.amount)) < 0.01) {
        const intTime = intExp.expenseDate ? new Date(intExp.expenseDate).getTime() : 0;
        const diffDays = Math.abs(extTime - intTime) / (1000 * 60 * 60 * 24);
        if (diffDays <= 3) {
          flaggedDuplicates.push({
            externalExpenseId: ext.id,
            financeExpenseId: intExp.id,
            amount: Number(ext.amount),
            differenceDays: Math.round(diffDays * 10) / 10,
            reason: `Potential duplicate: External feed expense (${ext.sourceSystem || "EXTERNAL"}) of ₹${ext.amount} matches internal claim (${intExp.category}) within ${Math.round(diffDays)} days.`,
          });
        }
      }
    }
  }

  const externalExpensesTotal = externalExpenses.reduce((sum: number, e: any) => sum + (Number(e.amount) || 0), 0);
  const internalExpensesTotal = validInternalExpenses.reduce((sum: number, e: any) => sum + (Number(e.amount) || 0), 0);
  const totalExpenses = externalExpensesTotal + internalExpensesTotal;
  const potentialDuplicateAmount = flaggedDuplicates.reduce((sum: number, d: any) => sum + (Number(d.amount) || 0), 0);
  const adjustedExpensesIfDuplicatesExcluded = Number(Math.max(0, totalExpenses - potentialDuplicateAmount).toFixed(2));

  return {
    totalExpenses: Number(totalExpenses.toFixed(2)),
    externalExpensesTotal: Number(externalExpensesTotal.toFixed(2)),
    internalExpensesTotal: Number(internalExpensesTotal.toFixed(2)),
    flaggedDuplicates,
    potentialDuplicateAmount: Number(potentialDuplicateAmount.toFixed(2)),
    adjustedExpensesIfDuplicatesExcluded,
    internalExpensesCount: validInternalExpenses.length,
    externalExpensesCount: externalExpenses.length,
    validInternalExpenses,
    externalExpenses,
  };
}

export interface IngestExternalExpenseInput {
  organizationId: string;
  sourceSystem?: string;
  date: Date | string;
  amount: number;
  currency?: string;
  category?: string | null;
  externalId?: string | null;
  batchHash?: string | null;
  rowIndex?: number | null;
}

export interface IngestExternalExpenseResult {
  expense: any;
  isDuplicate: boolean;
  status: "CREATED" | "IDEMPOTENT_REPLAY";
}

/**
 * Ingests an external operational/bank-feed expense record idempotently.
 * Enforces organization-scoped externalId namespacing to conform to global database unique constraints,
 * checks transaction payload consistency on existing records, and safely handles database P2002 concurrency races.
 */
export async function ingestExternalExpense(
  input: IngestExternalExpenseInput
): Promise<IngestExternalExpenseResult> {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw AppError.badRequest("Expense amount must be a positive number.");
  }
  if (!input.organizationId) {
    throw AppError.badRequest("organizationId is required for expense ingestion.");
  }

  const currency = (input.currency || "USD").toUpperCase();
  const sourceSystem = input.sourceSystem || "UPLOAD";
  const parsedDate = input.date instanceof Date ? input.date : new Date(input.date || Date.now());

  // Determine namespaced externalId
  let dbExternalId: string | null = null;
  if (input.externalId && typeof input.externalId === "string" && input.externalId.trim().length > 0) {
    dbExternalId = `${input.organizationId}:ext:${input.externalId.trim()}`;
  } else if (input.batchHash && typeof input.rowIndex === "number") {
    dbExternalId = `${input.organizationId}:upload:${input.batchHash}:r${input.rowIndex}`;
  }

  // Helper to validate payload parity on existing record
  const validateParity = (existing: any) => {
    if (existing.organizationId && existing.organizationId !== input.organizationId) {
      throw AppError.forbidden("Access denied: External expense ID belongs to another organization.");
    }
    const amountDiff = Math.abs(Number(existing.amount) - amount);
    const existingCurrency = (existing.currency || "USD").toUpperCase();
    const existingDateStr = new Date(existing.date).toISOString().slice(0, 10);
    const incomingDateStr = parsedDate.toISOString().slice(0, 10);

    if (amountDiff > 0.001 || existingCurrency !== currency || existingDateStr !== incomingDateStr) {
      throw AppError.conflict(
        `Conflicting financial data for external expense '${input.externalId || dbExternalId}'. ` +
        `Existing: amount=${existing.amount} ${existingCurrency} on ${existingDateStr}. ` +
        `Incoming: amount=${amount} ${currency} on ${incomingDateStr}.`
      );
    }
  };

  if (dbExternalId) {
    // 1. Check existing record
    const existing = await prisma.expense.findFirst({
      where: { externalId: dbExternalId },
    });

    if (existing) {
      validateParity(existing);
      return {
        expense: existing,
        isDuplicate: true,
        status: "IDEMPOTENT_REPLAY",
      };
    }

    // 2. Insert with database constraint protection
    try {
      const created = await prisma.expense.create({
        data: {
          organizationId: input.organizationId,
          externalId: dbExternalId,
          sourceSystem,
          date: parsedDate,
          amount,
          currency,
          category: input.category || null,
        },
      });

      return {
        expense: created,
        isDuplicate: false,
        status: "CREATED",
      };
    } catch (error: any) {
      // 3. Handle concurrent P2002 race outside failed operation
      if (error?.code === "P2002") {
        const raceExisting = await prisma.expense.findFirst({
          where: { externalId: dbExternalId },
        });
        if (raceExisting) {
          validateParity(raceExisting);
          return {
            expense: raceExisting,
            isDuplicate: true,
            status: "IDEMPOTENT_REPLAY",
          };
        }
      }
      throw error;
    }
  }

  // 4. Ad-hoc expense with no externalId or batch index
  const created = await prisma.expense.create({
    data: {
      organizationId: input.organizationId,
      externalId: null,
      sourceSystem,
      date: parsedDate,
      amount,
      currency,
      category: input.category || null,
    },
  });

  return {
    expense: created,
    isDuplicate: false,
    status: "CREATED",
  };
}
