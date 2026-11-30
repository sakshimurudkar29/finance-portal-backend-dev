import { Router } from "express";
import {
  generatePayslip,
  getAllPayslips,
  getPayslipById,
  deletePayslip,
  getEmployeeSelfPayslips,
  getEmployeeSelfPayslipById,
} from "../../services/hr/payslipService";
import { prisma } from "../../lib/prisma";
import { requirePermission } from "../../middleware/requirePermission";
import { PERMISSIONS } from "../../shared/constants/permissions";
import path from "path";
import fs from "fs";


export const payslipRouter = Router();

/**
 * @swagger
 * /hr/payslips/my-payslips:
 *   get:
 *     summary: Get my payslips (Employee Self-Service)
 *     description: Retrieve all personal payslips for the authenticated employee with intra-organizational privacy protection.
 *     tags:
 *       - HR Payslips
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Employee payslips fetched successfully.
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden (missing organization context)
 *       404:
 *         description: Employee profile not found
 */
payslipRouter.get("/my-payslips", async (req, res, next) => {
  try {
    const userId = req.user!.userId;
    const organizationId = req.user!.organizationId!;

    const payslips = await getEmployeeSelfPayslips(userId, organizationId);

    return res.status(200).json({
      success: true,
      data: payslips,
    });
  } catch (error: any) {
    if (error.message === "Employee profile not found for this user.") {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }
    return next(error);
  }
});

/**
 * @swagger
 * /hr/payslips/my-payslips/{id}/download:
 *   get:
 *     summary: Download my payslip PDF (Employee Self-Service)
 *     description: Download personal employee payslip PDF with intra-organizational privacy protection.
 *     tags:
 *       - HR Payslips
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Payslip ID
 *     responses:
 *       200:
 *         description: Payslip PDF downloaded successfully
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden (missing organization context)
 *       404:
 *         description: Payslip or PDF not found
 */
payslipRouter.get("/my-payslips/:id/download", async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user!.userId;
    const organizationId = req.user!.organizationId!;

    const payslip = await getEmployeeSelfPayslipById(id, userId, organizationId);

    if (!payslip.pdfUrl) {
      return res.status(404).json({
        success: false,
        message: "PDF not generated",
      });
    }

    const filePath = path.join(process.cwd(), payslip.pdfUrl);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        message: "PDF file not found",
      });
    }

    return res.download(filePath);
  } catch (error: any) {
    if (
      error.message === "Employee profile not found for this user." ||
      error.message === "Payslip not found."
    ) {
      return res.status(404).json({
        success: false,
        message: error.message,
      });
    }
    return next(error);
  }
});

/**
 * @openapi
 * /hr/payslips/generate:
 *   post:
 *     tags:
 *       - HR Payslips
 *     summary: Generate employee payslip
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - employeeId
 *               - month
 *               - year
 *             properties:
 *               employeeId:
 *                 type: string
 *               month:
 *                 type: integer
 *               year:
 *                 type: integer
 *     responses:
 *       200:
 *         description: Payslip generated successfully
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 */
payslipRouter.post("/generate", requirePermission(PERMISSIONS.PAYSLIPS_CREATE), async (req, res, next) => {
  try {
    const { employeeId, month, year } = req.body;
    const organizationId = req.user!.organizationId!;

    const payslip = await generatePayslip(
      employeeId,
      month,
      year,
      organizationId
    );

    return res.json({
      success: true,
      data: payslip,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * @swagger
 * /hr/payslips/{id}/download:
 *   get:
 *     summary: Download employee payslip PDF
 *     tags:
 *       - HR Payslips
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Payslip ID
 *     responses:
 *       200:
 *         description: Payslip PDF downloaded successfully
 *         content:
 *           application/pdf:
 *             schema:
 *               type: string
 *               format: binary
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Payslip or PDF not found
 *       500:
 *         description: Internal server error
 */
payslipRouter.get("/:id/download", requirePermission(PERMISSIONS.PAYSLIPS_VIEW), async (req, res) => {
  try {
    const { id } = req.params;
    const organizationId = req.user!.organizationId!;

    const payslip = await prisma.payslip.findFirst({
      where: {
        id,
        employee: {
          organizationId,
        },
      },
    });

    if (!payslip) {
      return res.status(404).json({
        message: "Payslip not found",
      });
    }

    if (!payslip.pdfUrl) {
      return res.status(404).json({
        message: "PDF not generated",
      });
    }

    const filePath = path.join(process.cwd(), payslip.pdfUrl);

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        message: "PDF file not found",
      });
    }

    return res.download(filePath);
  } catch (error) {
    console.error(error);

    return res.status(500).json({
      message: "Failed to download payslip",
    });
  }
});


/**
 * @swagger
 * /hr/payslips:
 *   get:
 *     summary: Get all payslips
 *     description: Retrieve all employee payslips with employee details.
 *     tags:
 *       - HR Payslips
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Payslips fetched successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       id:
 *                         type: string
 *                       employeeId:
 *                         type: string
 *                       month:
 *                         type: integer
 *                         example: 7
 *                       year:
 *                         type: integer
 *                         example: 2026
 *                       basicSalary:
 *                         type: number
 *                         example: 50000
 *                       hra:
 *                         type: number
 *                         example: 20000
 *                       allowances:
 *                         type: number
 *                         example: 7500
 *                       bonus:
 *                         type: number
 *                         example: 5000
 *                       deductions:
 *                         type: number
 *                         example: 5000
 *                       netSalary:
 *                         type: number
 *                         example: 77500
 *                       pdfUrl:
 *                         type: string
 *                         example: /uploads/payslips/cmr12345.pdf
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       500:
 *         description: Internal server error.
 */
payslipRouter.get("/", requirePermission(PERMISSIONS.PAYSLIPS_VIEW), async (req, res) => {
  try {
    const organizationId = req.user!.organizationId!;
    const payslips = await getAllPayslips(organizationId);
    return res.json({
      success: true,
      data: payslips,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({
      success: false,
      message: "Failed to fetch payslips",
    });
  }
});

/**
 * @swagger
 * /hr/payslips/{id}:
 *   get:
 *     summary: Get payslip by ID
 *     description: Fetch details of a specific employee payslip.
 *     tags:
 *       - HR Payslips
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Payslip ID
 *     responses:
 *       200:
 *         description: Payslip fetched successfully.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                   example: true
 *                 data:
 *                   type: object
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Payslip not found.
 *       500:
 *         description: Internal server error.
 */
payslipRouter.get("/:id", requirePermission(PERMISSIONS.PAYSLIPS_VIEW), async (req, res) => {
  try {
    const organizationId = req.user!.organizationId!;
    const payslip = await getPayslipById(req.params.id, organizationId);

    return res.status(200).json({
      success: true,
      data: payslip,
    });
  } catch (error: any) {
    return res.status(404).json({
      success: false,
      message: error.message,
    });
  }
});


/**
 * @swagger
 * /hr/payslips/{id}:
 *   delete:
 *     summary: Delete payslip
 *     description: Delete a payslip and its generated PDF.
 *     tags:
 *       - HR Payslips
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Payslip ID
 *     responses:
 *       200:
 *         description: Payslip deleted successfully.
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Permission denied
 *       404:
 *         description: Payslip not found.
 *       500:
 *         description: Internal server error.
 */
payslipRouter.delete("/:id", requirePermission(PERMISSIONS.PAYSLIPS_CREATE), async (req, res) => {
  try {
    const organizationId = req.user!.organizationId!;
    const result = await deletePayslip(req.params.id, organizationId);

    return res.status(200).json({
      success: true,
      message: result.message,
    });
  } catch (error: any) {
    return res.status(404).json({
      success: false,
      message: error.message,
    });
  }
});