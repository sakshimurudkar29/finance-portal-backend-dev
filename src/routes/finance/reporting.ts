import { Router } from "express";
import {
  getPnLReport,
  getRevenueReport,
  getExpenseReport,
  getCashVsAccrualReport,
} from "../../services/finance/reportingService";
import { requirePermission } from "../../middleware/requirePermission";
import { PERMISSIONS } from "../../shared/constants/permissions";
import { logger } from "../../shared/logger";

export const reportingRouter = Router();

/**
 * @swagger
 * /finance/reports/pnl:
 *   get:
 *     summary: Get Profit and Loss report
 *     tags:
 *       - Finance
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Profit and Loss report generated successfully.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Permission denied.
 *       500:
 *         description: Internal server error.
 */
reportingRouter.get("/pnl", requirePermission(PERMISSIONS.REPORTS_VIEW), async (req, res) => {
  try {
    const organizationId = req.user!.organizationId!;
    const report = await getPnLReport(organizationId);

    return res.json({
      success: true,
      data: report,
    });
  } catch (error: any) {
    logger.error({ requestId: res.locals?.requestId, err: error }, "Failed to generate PnL report.");
    return res.status(500).json({
      success: false,
      message: "Failed to generate financial report.",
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
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Revenue report fetched successfully.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Permission denied.
 *       500:
 *         description: Internal server error.
 */
reportingRouter.get("/revenue", requirePermission(PERMISSIONS.REPORTS_VIEW), async (req, res) => {
  try {
    const organizationId = req.user!.organizationId!;
    const report = await getRevenueReport(organizationId);

    return res.json({
      success: true,
      ...report,
    });
  } catch (error: any) {
    logger.error({ requestId: res.locals?.requestId, err: error }, "Failed to generate revenue report.");
    return res.status(500).json({
      success: false,
      message: "Failed to generate financial report.",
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
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Expense report fetched successfully.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Permission denied.
 *       500:
 *         description: Internal server error.
 */
reportingRouter.get("/expenses", requirePermission(PERMISSIONS.REPORTS_VIEW), async (req, res) => {
  try {
    const organizationId = req.user!.organizationId!;
    const report = await getExpenseReport(organizationId);

    return res.json({
      success: true,
      ...report,
    });
  } catch (error: any) {
    logger.error({ requestId: res.locals?.requestId, err: error }, "Failed to generate expense report.");
    return res.status(500).json({
      success: false,
      message: "Failed to generate financial report.",
    });
  }
});

/**
 * @swagger
 * /finance/reports/cash-vs-accrual:
 *   get:
 *     summary: Get Cash vs Accrual Revenue Comparison Report
 *     tags:
 *       - Finance
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Cash vs accrual comparison report generated successfully.
 *       401:
 *         description: Unauthorized.
 *       403:
 *         description: Permission denied.
 *       500:
 *         description: Internal server error.
 */
reportingRouter.get("/cash-vs-accrual", requirePermission(PERMISSIONS.REPORTS_VIEW), async (req, res) => {
  try {
    const organizationId = req.user!.organizationId!;
    const report = await getCashVsAccrualReport(organizationId);

    return res.json({
      success: true,
      data: report,
    });
  } catch (error: any) {
    logger.error({ requestId: res.locals?.requestId, err: error }, "Failed to generate cash vs accrual report.");
    return res.status(500).json({
      success: false,
      message: "Failed to generate financial report.",
    });
  }
});
