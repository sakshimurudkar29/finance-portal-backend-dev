import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { generateCSV } from "../../utils/csv";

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
  status: z.enum([
    "PENDING",
    "APPROVED",
    "REIMBURSED",
  ]).optional(),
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
 */
expenseRouter.post("/create", async (req, res, next) => {
  try {
    const input = createExpenseSchema.parse(req.body);

    const expense = await prisma.financeExpense.create({
      data: {
        organizationId: req.user!.organizationId!,
        submittedById: req.user!.userId,

        category: input.category,
        amount: input.amount,
        description: input.description,
        expenseDate: new Date(input.expenseDate),
      },
    });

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
 */
expenseRouter.get("/get-expenses", async (req, res, next) => {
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
 *       404:
 *         description: Expense not found
 */
expenseRouter.get("/get-expense/:id", async (req, res, next) => {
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

    return res.json(expense);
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
 */
expenseRouter.patch("/update-expense/:id", async (req, res, next) => {
  try {
    const input = updateExpenseSchema.parse(req.body);

    const expense = await prisma.financeExpense.update({
      where: {
        id: req.params.id,
      },
      data: {
        ...input,
        ...(input.expenseDate && {
          expenseDate: new Date(input.expenseDate),
        }),
      },
    });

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
 */
expenseRouter.patch("/approve/:id", async (req, res, next) => {
  try {
    const expense = await prisma.financeExpense.update({
      where: {
        id: req.params.id,
      },
      data: {
        status: "APPROVED",
      },
    });

    return res.json(expense);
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
 */
expenseRouter.patch("/reimburse/:id", async (req, res, next) => {
  try {
    const expense = await prisma.financeExpense.update({
      where: {
        id: req.params.id,
      },
      data: {
        status: "REIMBURSED",
      },
    });

    return res.json(expense);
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
 */
expenseRouter.delete("/delete-expense/:id", async (req, res, next) => {
  try {
    await prisma.financeExpense.delete({
      where: {
        id: req.params.id,
      },
    });

    return res.json({
      message: "Expense deleted successfully",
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
expenseRouter.get("/dashboard", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;

    const totalRevenue = await prisma.revenue.aggregate({
      where: {
        organizationId,
      },
      _sum: {
        amount: true,
      },
    });

    const totalExpenses = await prisma.financeExpense.aggregate({
      where: {
        organizationId,
      },
      _sum: {
        amount: true,
      },
    });

    const pendingExpenses = await prisma.financeExpense.count({
      where: {
        organizationId,
        status: "PENDING",
      },
    });

    const approvedExpenses = await prisma.financeExpense.count({
      where: {
        organizationId,
        status: "APPROVED",
      },
    });

    const reimbursedExpenses = await prisma.financeExpense.count({
      where: {
        organizationId,
        status: "REIMBURSED",
      },
    });

    const outstandingInvoices = await prisma.invoice.count({
      where: {
        organizationId,
        status: {
          not: "PAID",
        },
      },
    });

    return res.json({
      totalRevenue: totalRevenue._sum.amount || 0,
      totalExpenses: totalExpenses._sum.amount || 0,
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
expenseRouter.get("/analytics", async (req, res, next) => {
  try {
    const analytics = await prisma.financeExpense.groupBy({
      by: ["category"],
      where: {
        organizationId: req.user!.organizationId!,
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
expenseRouter.get("/monthly-trend", async (req, res, next) => {
  try {
    const expenses = await prisma.financeExpense.findMany({
      where: {
        organizationId: req.user!.organizationId!,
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
expenseRouter.get("/export", async (req, res, next) => {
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