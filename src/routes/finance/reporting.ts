import { Router } from "express";
import {
  getPnLReport,
  getRevenueReport,
  getExpenseReport,
} from "../../services/finance/reportingService";

export const reportingRouter = Router();

/**
 * @swagger
 * /finance/reports/pnl:
 *   get:
 *     summary: Get Profit and Loss report
 *     tags:
 *       - Finance
 *     responses:
 *       200:
 *         description: Profit and Loss report generated successfully.
 *       500:
 *         description: Internal server error.
 */
reportingRouter.get("/pnl", async (req, res) => {
  try {
    const report = await getPnLReport();

    return res.json({
      success: true,
      data: report,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * @swagger
 * /finance/reports/revenue:
 *   get:
 *     summary: Get Revenue Report
 *     tags:
 *       - Finance
 *     responses:
 *       200:
 *         description: Revenue report fetched successfully.
 *       500:
 *         description: Internal server error.
 */
reportingRouter.get("/revenue", async (req, res) => {
  try {
    const report = await getRevenueReport();

    return res.json({
      success: true,
      ...report,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

/**
 * @swagger
 * /finance/reports/expenses:
 *   get:
 *     summary: Get Expense Report
 *     tags:
 *       - Finance
 *     responses:
 *       200:
 *         description: Expense report fetched successfully.
 *       500:
 *         description: Internal server error.
 */
reportingRouter.get("/expenses", async (req, res) => {
  try {
    const report = await getExpenseReport();

    return res.json({
      success: true,
      ...report,
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});