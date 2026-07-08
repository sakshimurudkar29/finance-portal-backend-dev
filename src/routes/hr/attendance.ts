import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { generateCSV } from "../../utils/csv";

export const attendanceRouter = Router();

/**
 * @openapi
 * /hr/attendance/check-in:
 *   post:
 *     tags: [HR]
 *     summary: Employee check in
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201:
 *         description: Check in successful
 *       404:
 *         description: Employee not found
 */
// POST /hr/attendance/check-in
attendanceRouter.post("/check-in", async (req, res, next) => {
  try {
    const employee = await prisma.employee.findUnique({
  where: {
    userId: req.user!.userId,
  },
  include: {
    shift: true,
  },
});

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    const attendance = await prisma.attendance.create({
      data: {
  employeeId: employee.id,
  shiftId: employee.shiftId,
  attendanceDate: new Date(),
  checkIn: new Date(),
},
    });

    return res.status(201).json(attendance);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /hr/attendance/check-out:
 *   post:
 *     tags: [HR]
 *     summary: Employee check out
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Check out successful
 *       404:
 *         description: Attendance record not found
 */
// POST /hr/attendance/check-out
attendanceRouter.post("/check-out", async (req, res, next) => {
  try {
    const employee = await prisma.employee.findUnique({
      where: {
        userId: req.user!.userId,
      },
    });

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    const attendance = await prisma.attendance.findFirst({
      where: {
        employeeId: employee.id,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    if (!attendance) {
      return res.status(404).json({
        message: "No attendance record found",
      });
    }

    const updatedAttendance = await prisma.attendance.update({
      where: {
        id: attendance.id,
      },
      data: {
        checkOut: new Date(),
      },
    });

    return res.json(updatedAttendance);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /hr/attendance/get-attendance:
 *   get:
 *     tags: [HR]
 *     summary: Get attendance records
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: employeeId
 *         schema:
 *           type: string
 *       - in: query
 *         name: startDate
 *         schema:
 *           type: string
 *       - in: query
 *         name: endDate
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Attendance records fetched successfully
 */
// GET /hr/attendance/get-attendance
attendanceRouter.get("/get-attendance", async (req, res, next) => {
  try {
    const { employeeId, startDate, endDate } = req.query;

    const attendance = await prisma.attendance.findMany({
      where: {
        ...(employeeId && { employeeId: employeeId as string }),
        ...(startDate &&
          endDate && {
            attendanceDate: {
              gte: new Date(startDate as string),
              lte: new Date(endDate as string),
            },
          }),
      },
      include: {
        employee: {
          include: {
            user: true,
            shift: true,
          },
        },
      },
      orderBy: {
        attendanceDate: "desc",
      },
    });

    return res.json(attendance);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /hr/attendance/today-summary:
 *   get:
 *     tags: [HR]
 *     summary: Get attendance summary for today
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Attendance summary fetched successfully
 */
// GET /hr/attendance/today-summary
attendanceRouter.get("/today-summary", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;

    const totalEmployees = await prisma.employee.count({
      where: {
        organizationId,
      },
    });

    const presentToday = await prisma.attendance.count({
      where: {
        attendanceDate: {
          gte: new Date(new Date().setHours(0, 0, 0, 0)),
          lte: new Date(new Date().setHours(23, 59, 59, 999)),
        },
      },
    });

    return res.json({
      totalEmployees,
      presentToday,
      absentToday: totalEmployees - presentToday,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /hr/attendance/export:
 *   get:
 *     tags: [HR]
 *     summary: Export attendance as CSV
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: CSV file
 */
attendanceRouter.get("/export", async (req, res, next) => {
  try {
    const attendance = await prisma.attendance.findMany({
      include: {
        employee: {
          include: {
            user: true,
            shift: true,
          },
        },
      },
    });

    const formatted = attendance.map((record) => ({
  id: record.id,
  employeeId: record.employeeId,
  employeeName: record.employee.user.name,
  shift: record.employee.shift?.name || "",
  shiftStart: record.employee.shift?.startTime || "",
  shiftEnd: record.employee.shift?.endTime || "",
  attendanceDate: record.attendanceDate.toISOString(),
  checkIn: record.checkIn?.toISOString() || "",
  checkOut: record.checkOut?.toISOString() || "",
  createdAt: record.createdAt.toISOString(),
}));

    if (formatted.length === 0) {
      const emptyCSV =
        "id,employeeId,employeeName,attendanceDate,checkIn,checkOut,createdAt\n";

      res.header("Content-Type", "text/csv");
      res.attachment(`attendance-${Date.now()}.csv`);

      return res.send(emptyCSV);
    }

    const csv = generateCSV(formatted);

    res.header("Content-Type", "text/csv");
    res.attachment(`attendance-${Date.now()}.csv`);

    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});



