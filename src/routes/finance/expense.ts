import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";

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