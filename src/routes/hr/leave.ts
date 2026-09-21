import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";
import { runAutomation } from "../../services/automation.service";
import { AutomationTrigger } from "@prisma/client";
import { HrNotificationAdapter } from "../../services/notification/adapters/hrNotification.adapter";
import { logger } from "../../shared/logger";

export const leaveRouter = Router();

const applyLeaveSchema = z.object({
  startDate: z.string(),
  endDate: z.string(),
  reason: z.string(),
  type: z.enum(["SICK", "CASUAL", "EARNED"]),
});


/**
 * @openapi
 * /hr/leaves/apply:
 *   post:
 *     tags: [HR]
 *     summary: Apply for leave
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Leave request created successfully
 *       404:
 *         description: Employee not found
 */

// POST /hr/leaves/apply
leaveRouter.post("/apply", async (req, res, next) => {
  try {
    const input = applyLeaveSchema.parse(req.body);

    const employee = await prisma.employee.findUnique({
      where: {
        userId: req.user!.userId,
      },
      include: {
        user: true,
      },
    });

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    const leaveRequest = await prisma.leaveRequest.create({
      data: {
        employeeId: employee.id,
        startDate: new Date(input.startDate),
        endDate: new Date(input.endDate),
        reason: input.reason,
        type: input.type,
      },
    });

    // Notify via HR adapter
    try {
      await HrNotificationAdapter.notifyLeaveApplied({
        organizationId: employee.organizationId,
        leaveId: leaveRequest.id,
        employeeId: employee.id,
        employeeName: employee.user?.name || undefined,
        leaveType: leaveRequest.type,
        startDate: leaveRequest.startDate,
        endDate: leaveRequest.endDate,
        reason: leaveRequest.reason,
        actorId: req.user!.userId,
      });
    } catch (notifErr: any) {
      logger.error({ err: notifErr?.message, leaveId: leaveRequest.id }, "Failed to dispatch leave applied notification");
    }

    // ✅ ADDED: trigger automation AFTER leave creation
    try {
      await runAutomation(AutomationTrigger.LEAVE_APPLIED, {
        leaveId: leaveRequest.id,
        organizationId: employee.organizationId, // ✅ IMPORTANT
      });
    } catch (e) {
      console.error("Automation failed:", e); // ✅ safe wrapper
    }
    return res.status(201).json(leaveRequest);
  } catch (err) {
    return next(err);
  }
});



/**
 * @openapi
 * /hr/leaves/get-leaves:
 *   get:
 *     tags: [HR]
 *     summary: Get all leave requests
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: status
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Leave requests fetched successfully
 */
// GET /hr/leaves/get-leaves
leaveRouter.get("/get-leaves", async (req, res, next) => {
  try {
    const { status } = req.query;

    const leaves = await prisma.leaveRequest.findMany({
      where: {
        ...(status && { status: status as any }),
      },
      include: {
        employee: {
          include: {
            user: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(leaves);
  } catch (err) {
    return next(err);
  }
});



/**
 * @openapi
 * /hr/leaves/get-leave/{id}:
 *   get:
 *     tags: [HR]
 *     summary: Get leave request by id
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
 *         description: Leave request fetched successfully
 *       404:
 *         description: Leave request not found
 */
// GET /hr/leaves/get-leave/:id
leaveRouter.get("/get-leave/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    const leave = await prisma.leaveRequest.findUnique({
      where: {
        id,
      },
      include: {
        employee: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!leave) {
      return res.status(404).json({
        message: "Leave request not found",
      });
    }

    return res.json(leave);
  } catch (err) {
    return next(err);
  }
});



/**
 * @openapi
 * /hr/leaves/approve/{id}:
 *   patch:
 *     tags: [HR]
 *     summary: Approve leave request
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
 *         description: Leave request approved successfully
 *       404:
 *         description: Leave request not found
 */
// PATCH /hr/leaves/approve/:id
leaveRouter.patch("/approve/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    const leave = await prisma.leaveRequest.findUnique({
      where: { id },
      include: {
        employee: { select: { id: true, userId: true, organizationId: true } },
      },
    });

    if (!leave) {
      return res.status(404).json({
        message: "Leave request not found",
      });
    }

    const updatedLeave = await prisma.leaveRequest.update({
      where: { id },
      data: {
        status: "APPROVED",
        approvedBy: req.user!.userId,
        approvedAt: new Date(),
      },
    });

    // Notify via HR adapter
    try {
      if (leave.employee) {
        await HrNotificationAdapter.notifyLeaveApproved({
          organizationId: leave.employee.organizationId,
          leaveId: updatedLeave.id,
          employeeId: leave.employee.id,
          employeeUserId: leave.employee.userId,
          decidedById: req.user!.userId,
          leaveType: updatedLeave.type,
          actorId: req.user!.userId,
        });
      }
    } catch (notifErr: any) {
      logger.error({ err: notifErr?.message, leaveId: updatedLeave.id }, "Failed to dispatch leave approved notification");
    }

    return res.json(updatedLeave);
  } catch (err) {
    return next(err);
  }
});



/**
 * @openapi
 * /hr/leaves/reject/{id}:
 *   patch:
 *     tags: [HR]
 *     summary: Reject leave request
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
 *         description: Leave request rejected successfully
 *       404:
 *         description: Leave request not found
 */
// PATCH /hr/leaves/reject/:id
leaveRouter.patch("/reject/:id", async (req, res, next) => {
  try {
    const { id } = req.params;

    const leave = await prisma.leaveRequest.findUnique({
      where: { id },
      include: {
        employee: { select: { id: true, userId: true, organizationId: true } },
      },
    });

    if (!leave) {
      return res.status(404).json({
        message: "Leave request not found",
      });
    }

    const updatedLeave = await prisma.leaveRequest.update({
      where: { id },
      data: {
        status: "REJECTED",
        approvedBy: req.user!.userId,
        approvedAt: new Date(),
      },
    });

    // Notify via HR adapter
    try {
      if (leave.employee) {
        await HrNotificationAdapter.notifyLeaveRejected({
          organizationId: leave.employee.organizationId,
          leaveId: updatedLeave.id,
          employeeId: leave.employee.id,
          employeeUserId: leave.employee.userId,
          decidedById: req.user!.userId,
          leaveType: updatedLeave.type,
          actorId: req.user!.userId,
        });
      }
    } catch (notifErr: any) {
      logger.error({ err: notifErr?.message, leaveId: updatedLeave.id }, "Failed to dispatch leave rejected notification");
    }

    return res.json(updatedLeave);
  } catch (err) {
    return next(err);
  }
});