import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { generateCSV } from "../../utils/csv";
import { requirePermission } from "../../middleware/requirePermission";
import { PERMISSIONS } from "../../shared/constants/permissions";
import {
  createExpense,
  updateExpense,
  approveExpense,
  rejectExpense,
  reimburseExpense,
  reverseExpense,
  getExpenseAuditHistory,
  isExpenseRejectedOrReversed,
} from "../../services/finance/expenseCoordinator.service";
import { FinanceExpenseCategory } from "@prisma/client";

export const expenseRouter = Router();

const createExpenseSchema = z.object({
  category: z.enum([
    "TRAVEL",
    "OFFICE",
    "MARKETING",
    "SALARY",
    "OTHER",
  ]),
  amount: z.number().positive(),
  description: z.string().optional(),
  expenseDate: z.string(),
});

const updateExpenseSchema = z.object({
  category: z.enum([
    "TRAVEL",
    "OFFICE",
    "MARKETING",
    "SALARY",
    "OTHER",
  ]).optional(),
  amount: z.number().positive().optional(),
  description: z.string().optional(),
  expenseDate: z.string().optional(),
});

/**
 * @openapi
 * /finance/expenses/create:
 *   post:
 *     tags: [Finance]
 *     summary: Create expense
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - category
 *               - amount
 *               - expenseDate
 *             properties:
 *               category:
 *                 type: string
 *                 enum:
 *                   - TRAVEL
 *                   - OFFICE
 *                   - MARKETING
 *                   - SALARY
 *                   - OTHER
 *               amount:
 *                 type: number
 *               description:
 *                 type: string
 *               expenseDate:
 *                 type: string
 *                 format: date
 *     responses:
 *       201:
 *         description: Expense created successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
expenseRouter.post("/create", requirePermission(PERMISSIONS.EXPENSES_CREATE), async (req, res, next) => {
  try {
    const input = createExpenseSchema.parse(req.body);

    const expense = await createExpense(
      {
        category: input.category as FinanceExpenseCategory,
        amount: input.amount,
        description: input.description,
        expenseDate: input.expenseDate,
      },
      {
        userId: req.user!.userId,
        organizationId: req.user!.organizationId!,
        role: req.user!.role,
      }
    );

    return res.status(201).json(expense);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /finance/expenses/get-expenses:
 *   get:
 *     tags: [Finance]
 *     summary: Get all expenses
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Expenses fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
expenseRouter.get("/get-expenses", requirePermission(PERMISSIONS.EXPENSES_VIEW), async (req, res, next) => {
  try {
    const expenses = await prisma.financeExpense.findMany({
      where: {
        organizationId: req.user!.organizationId!,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(expenses);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /finance/expenses/get-expense/{id}:
 *   get:
 *     tags: [Finance]
 *     summary: Get expense by id
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Expense fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Expense not found
 */
expenseRouter.get("/get-expense/:id", requirePermission(PERMISSIONS.EXPENSES_VIEW), async (req, res, next) => {
  try {
    const expense = await prisma.financeExpense.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
    });

    if (!expense) {
      return res.status(404).json({
        message: "Expense not found",
      });
    }

    const { isRejected, isReversed, rejectionReason, reversalReason } = await isExpenseRejectedOrReversed(
      expense.id,
      req.user!.organizationId!
    );

    return res.json({
      ...expense,
      isRejected,
      isReversed,
      ...(rejectionReason && { rejectionReason }),
      ...(reversalReason && { reversalReason }),
    });
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /finance/expenses/update-expense/{id}:
 *   patch:
 *     tags: [Finance]
 *     summary: Update expense
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Expense updated successfully
 *       400:
 *         description: Invalid status transition or payload
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Expense not found
 */
expenseRouter.patch("/update-expense/:id", requirePermission(PERMISSIONS.EXPENSES_CREATE), async (req, res, next) => {
  try {
    const input = updateExpenseSchema.parse(req.body);

    const expense = await updateExpense(
      req.params.id,
      {
        category: input.category as FinanceExpenseCategory | undefined,
        amount: input.amount,
        description: input.description,
        expenseDate: input.expenseDate,
      },
      {
        userId: req.user!.userId,
        organizationId: req.user!.organizationId!,
        role: req.user!.role,
        canApprove: req.user!.role === "ADMIN" || req.user!.role === "CEO" || req.user!.role === "CFO",
      }
    );

    return res.json(expense);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /finance/expenses/approve/{id}:
 *   patch:
 *     tags: [Finance]
 *     summary: Approve expense
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Expense approved successfully
 *       400:
 *         description: Invalid state transition
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Expense not found
 */
expenseRouter.patch("/approve/:id", requirePermission(PERMISSIONS.EXPENSES_APPROVE), async (req, res, next) => {
  try {
    const expense = await approveExpense(req.params.id, {
      userId: req.user!.userId,
      organizationId: req.user!.organizationId!,
      role: req.user!.role,
    });

    return res.json(expense);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /finance/expenses/reject/{id}:
 *   patch:
 *     tags: [Finance]
 *     summary: Reject expense claim with reason
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - reason
 *             properties:
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Expense claim rejected
 *       400:
 *         description: Invalid state or missing reason
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Expense not found
 */
expenseRouter.patch("/reject/:id", requirePermission(PERMISSIONS.EXPENSES_APPROVE), async (req, res, next) => {
  try {
    const reason = req.body.reason || "Expense claim rejected by manager";
    const result = await rejectExpense(
      req.params.id,
      { reason },
      {
        userId: req.user!.userId,
        organizationId: req.user!.organizationId!,
        role: req.user!.role,
      }
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /finance/expenses/reimburse/{id}:
 *   patch:
 *     tags: [Finance]
 *     summary: Reimburse expense
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Expense reimbursed successfully
 *       400:
 *         description: Invalid state transition
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Expense not found
 */
expenseRouter.patch("/reimburse/:id", requirePermission(PERMISSIONS.EXPENSES_APPROVE), async (req, res, next) => {
  try {
    const expense = await reimburseExpense(
      req.params.id,
      {
        method: req.body.method,
        reference: req.body.reference,
        notes: req.body.notes,
      },
      {
        userId: req.user!.userId,
        organizationId: req.user!.organizationId!,
        role: req.user!.role,
      }
    );

    return res.json(expense);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /finance/expenses/reverse/{id}:
 *   post:
 *     tags: [Finance]
 *     summary: Reverse an approved or reimbursed expense
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - reason
 *             properties:
 *               reason:
 *                 type: string
 *     responses:
 *       200:
 *         description: Expense reversal recorded successfully
 *       400:
 *         description: Invalid state or missing reason
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Expense not found
 */
expenseRouter.post("/reverse/:id", requirePermission(PERMISSIONS.EXPENSES_APPROVE), async (req, res, next) => {
  try {
    const reason = req.body.reason || "Reversal requested by finance";
    const result = await reverseExpense(
      req.params.id,
      { reason },
      {
        userId: req.user!.userId,
        organizationId: req.user!.organizationId!,
        role: req.user!.role,
      }
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /finance/expenses/history/{id}:
 *   get:
 *     tags: [Finance]
 *     summary: Get immutable audit history for an expense
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Audit history fetched successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
expenseRouter.get("/history/:id", requirePermission(PERMISSIONS.EXPENSES_VIEW), async (req, res, next) => {
  try {
    const history = await getExpenseAuditHistory(req.params.id, req.user!.organizationId!);
    return res.json({ success: true, data: history });
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /finance/expenses/delete-expense/{id}:
 *   delete:
 *     tags: [Finance]
 *     summary: Delete expense
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Expense deleted successfully
 *       400:
 *         description: Cannot delete approved or reimbursed expense
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Expense not found
 */
expenseRouter.delete("/delete-expense/:id", requirePermission(PERMISSIONS.EXPENSES_CREATE), async (req, res, next) => {
  try {
    const existing = await prisma.financeExpense.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
    });

    if (!existing) {
      return res.status(404).json({
        message: "Expense not found",
      });
    }

    if (existing.status !== "PENDING") {
      return res.status(400).json({
        message: "Cannot delete an approved or reimbursed expense",
        code: "DELETION_DISABLED",
      });
    }

    // Permanent deletion of expense claims is disabled to preserve financial records and immutable audit history.
    // Claims can be rejected via PATCH /reject/:id. Full cancellation state transition is deferred pending schema migration.
    return res.status(400).json({
      message: "Permanent deletion of expense claims is disabled to preserve financial records and audit history. Cancellation requires a deferred schema migration.",
      code: "DELETION_DISABLED",
    });
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /finance/expenses/dashboard:
 *   get:
 *     tags: [Finance]
 *     summary: Finance dashboard summary
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Dashboard data fetched successfully
 */
expenseRouter.get("/dashboard", requirePermission(PERMISSIONS.EXPENSES_VIEW), async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;

    const [
      totalRevenue,
      internalExpensesAgg,
      externalExpensesAgg,
      pendingExpenses,
      approvedExpenses,
      reimbursedExpenses,
      outstandingInvoices,
    ] = await Promise.all([
      prisma.revenue.aggregate({
        where: {
          organizationId,
        },
        _sum: {
          amount: true,
        },
      }),
      prisma.financeExpense.aggregate({
        where: {
          organizationId,
          status: {
            in: ["APPROVED", "REIMBURSED"],
          },
        },
        _sum: {
          amount: true,
        },
      }),
      typeof (prisma as any).expense?.aggregate === "function"
        ? (prisma as any).expense.aggregate({
            where: {
              organizationId,
            },
            _sum: {
              amount: true,
            },
          })
        : Promise.resolve({ _sum: { amount: 0 } }),
      prisma.financeExpense.count({
        where: {
          organizationId,
          status: "PENDING",
        },
      }),
      prisma.financeExpense.count({
        where: {
          organizationId,
          status: "APPROVED",
        },
      }),
      prisma.financeExpense.count({
        where: {
          organizationId,
          status: "REIMBURSED",
        },
      }),
      prisma.invoice.count({
        where: {
          organizationId,
          status: {
            in: ["SENT", "PARTIALLY_PAID", "OVERDUE"],
          },
        },
      }),
    ]);

    const internalExpensesTotal = Number((internalExpensesAgg._sum.amount || 0).toFixed(2));
    const externalExpensesTotal = Number((externalExpensesAgg._sum.amount || 0).toFixed(2));
    const totalExpenses = Number((internalExpensesTotal + externalExpensesTotal).toFixed(2));

    return res.json({
      totalRevenue: totalRevenue._sum.amount || 0,
      totalExpenses,
      externalExpensesTotal,
      internalExpensesTotal,
      pendingExpenses,
      approvedExpenses,
      reimbursedExpenses,
      outstandingInvoices,
    });
  } catch (err) {
    return next(err);
  }
});
/**
 * @openapi
 * /finance/expenses/analytics:
 *   get:
 *     tags: [Finance]
 *     summary: Expense analytics by category
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Analytics fetched successfully
 */
expenseRouter.get("/analytics", requirePermission(PERMISSIONS.EXPENSES_VIEW), async (req, res, next) => {
  try {
    const analytics = await prisma.financeExpense.groupBy({
      by: ["category"],
      where: {
        organizationId: req.user!.organizationId!,
        status: { in: ["APPROVED", "REIMBURSED"] },
      },
      _sum: {
        amount: true,
      },
    });

    return res.json(analytics);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /finance/expenses/monthly-trend:
 *   get:
 *     tags: [Finance]
 *     summary: Monthly expense trend
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Monthly trend fetched successfully
 */
expenseRouter.get("/monthly-trend", requirePermission(PERMISSIONS.EXPENSES_VIEW), async (req, res, next) => {
  try {
    const expenses = await prisma.financeExpense.findMany({
      where: {
        organizationId: req.user!.organizationId!,
        status: { in: ["APPROVED", "REIMBURSED"] },
      },
      select: {
        amount: true,
        expenseDate: true,
      },
    });

    const monthlyData: Record<string, number> = {};

    expenses.forEach((expense) => {
      const month = expense.expenseDate.toISOString().slice(0, 7);

      monthlyData[month] =
        (monthlyData[month] || 0) + expense.amount;
    });

    const result = Object.entries(monthlyData).map(
      ([month, amount]) => ({
        month,
        amount,
      })
    );

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});




/**
 * @openapi
 * /finance/expenses/export:
 *   get:
 *     tags: [Finance]
 *     summary: Export finance expenses as CSV
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: CSV file generated
 */
expenseRouter.get("/export", requirePermission(PERMISSIONS.REPORTS_EXPORT), async (req, res, next) => {
  try {
    const expenses = await prisma.financeExpense.findMany({
      where: {
        organizationId: req.user!.organizationId!,
      },
      include: {
        submittedBy: true,
      },
    });

    const formatted = expenses.map((expense) => ({
      id: expense.id,
      category: expense.category,
      status: expense.status,
      amount: expense.amount,
      description: expense.description || "",
      submittedBy: expense.submittedBy.name,
      expenseDate: expense.expenseDate.toISOString(),
      createdAt: expense.createdAt.toISOString(),
    }));

    if (formatted.length === 0) {
      const emptyCSV =
        "id,category,status,amount,description,submittedBy,expenseDate,createdAt\n";

      res.header("Content-Type", "text/csv");
      res.attachment(`finance-expenses-${Date.now()}.csv`);

      return res.send(emptyCSV);
    }

    const csv = generateCSV(formatted);

    res.header("Content-Type", "text/csv");
    res.attachment(`finance-expenses-${Date.now()}.csv`);

    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});