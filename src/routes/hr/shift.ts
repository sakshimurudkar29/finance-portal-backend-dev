import { Router } from "express";
import { prisma } from "../../lib/prisma";

export const shiftRouter = Router();

/**
 * @swagger
 * /hr/shifts:
 *   post:
 *     summary: Create a shift
 *     tags:
 *       - HR Shift
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - organizationId
 *               - name
 *               - startTime
 *               - endTime
 *             properties:
 *               organizationId:
 *                 type: string
 *                 example: cmr59za7u0000us6662mu6yg0
 *               name:
 *                 type: string
 *                 example: Morning Shift
 *               startTime:
 *                 type: string
 *                 example: "09:00"
 *               endTime:
 *                 type: string
 *                 example: "18:00"
 *     responses:
 *       201:
 *         description: Shift created successfully
 */
shiftRouter.post("/", async (req, res) => {
  try {
    const {
      organizationId,
      name,
      startTime,
      endTime,
    } = req.body;

    const shift = await prisma.shift.create({
      data: {
        organizationId,
        name,
        startTime,
        endTime,
      },
    });

    res.status(201).json({
      success: true,
      data: shift,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Failed to create shift",
    });
  }
});

/**
 * @swagger
 * /hr/shifts:
 *   get:
 *     summary: Get all shifts
 *     tags:
 *       - HR Shift
 *     responses:
 *       200:
 *         description: List of shifts
 */
shiftRouter.get("/", async (req, res) => {
  try {
    const shifts = await prisma.shift.findMany({
      include: {
        employees: true,
      },
    });

    res.json({
      success: true,
      data: shifts,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch shifts",
    });
  }
});


/**
 * @swagger
 * /hr/shifts/assign/{employeeId}:
 *   put:
 *     summary: Assign shift to employee
 *     tags:
 *       - HR Shift
 *     parameters:
 *       - in: path
 *         name: employeeId
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - shiftId
 *             properties:
 *               shiftId:
 *                 type: string
 *                 example: cmrckegsf000h8cxx6nd00l1t
 *     responses:
 *       200:
 *         description: Shift assigned successfully
 */
shiftRouter.put("/assign/:employeeId", async (req, res) => {
  try {
    const { employeeId } = req.params;
    const { shiftId } = req.body;

    const employee = await prisma.employee.findUnique({
      where: {
        id: employeeId,
      },
    });

    if (!employee) {
      return res.status(404).json({
        success: false,
        message: "Employee not found",
      });
    }

    const shift = await prisma.shift.findUnique({
      where: {
        id: shiftId,
      },
    });

    if (!shift) {
      return res.status(404).json({
        success: false,
        message: "Shift not found",
      });
    }

    const updatedEmployee = await prisma.employee.update({
      where: {
        id: employeeId,
      },
      data: {
        shiftId,
      },
      include: {
        shift: true,
      },
    });

    res.json({
      success: true,
      message: "Shift assigned successfully",
      data: updatedEmployee,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Failed to assign shift",
    });
  }
});

/**
 * @swagger
 * /hr/shifts/{shiftId}/employees:
 *   get:
 *     summary: Get employees assigned to a shift
 *     tags:
 *       - HR Shift
 *     parameters:
 *       - in: path
 *         name: shiftId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Employees fetched successfully
 */
shiftRouter.get("/:shiftId/employees", async (req, res) => {
  try {
    const { shiftId } = req.params;

    const shift = await prisma.shift.findUnique({
      where: {
        id: shiftId,
      },
      include: {
        employees: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!shift) {
      return res.status(404).json({
        success: false,
        message: "Shift not found",
      });
    }

    res.json({
      success: true,
      data: shift,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch employees",
    });
  }
});

/**
 * @swagger
 * /hr/shifts/{shiftId}/employees:
 *   get:
 *     summary: Get employees assigned to a shift
 *     tags:
 *       - HR Shift
 *     parameters:
 *       - in: path
 *         name: shiftId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Employees fetched successfully
 */
shiftRouter.get("/:shiftId/employees", async (req, res) => {
  try {
    const { shiftId } = req.params;

    const shift = await prisma.shift.findUnique({
      where: {
        id: shiftId,
      },
      include: {
        employees: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!shift) {
      return res.status(404).json({
        success: false,
        message: "Shift not found",
      });
    }

    res.json({
      success: true,
      data: shift,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      success: false,
      message: "Failed to fetch employees",
    });
  }
});