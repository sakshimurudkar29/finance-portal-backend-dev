import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma";

export const employeeRouter = Router();

const createEmployeeSchema = z.object({
  userId: z.string(),
  department: z.string(),
  joinDate: z.string(),
  salary: z.number(),
});

const updateEmployeeSchema = z.object({
  department: z.string().optional(),
  joinDate: z.string().optional(),
  salary: z.number().optional(),
});

// POST /hr/employees/create
employeeRouter.post("/create", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const input = createEmployeeSchema.parse(req.body);

    const employee = await prisma.employee.create({
      data: {
        organizationId,
        userId: input.userId,
        department: input.department,
        joinDate: new Date(input.joinDate),
        salary: input.salary,
      },
      include: {
        user: true,
      },
    });

    return res.status(201).json(employee);
  } catch (err) {
    return next(err);
  }
});

// GET /hr/employees/get-employees
employeeRouter.get("/get-employees", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;

    const employees = await prisma.employee.findMany({
      where: { organizationId },
      include: {
        user: true,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(employees);
  } catch (err) {
    return next(err);
  }
});

// GET /hr/employees/get-employee/:id
employeeRouter.get("/get-employee/:id", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const { id } = req.params;

    const employee = await prisma.employee.findFirst({
      where: {
        id,
        organizationId,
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

    return res.json(employee);
  } catch (err) {
    return next(err);
  }
});

// PATCH /hr/employees/update-employee/:id
employeeRouter.patch("/update-employee/:id", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const { id } = req.params;

    const input = updateEmployeeSchema.parse(req.body);

    const existingEmployee = await prisma.employee.findFirst({
      where: {
        id,
        organizationId,
      },
    });

    if (!existingEmployee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    const updatedEmployee = await prisma.employee.update({
      where: {
        id,
      },
      data: {
        ...(input.department && { department: input.department }),
        ...(input.joinDate && { joinDate: new Date(input.joinDate) }),
        ...(input.salary !== undefined && { salary: input.salary }),
      },
      include: {
        user: true,
      },
    });

    return res.json(updatedEmployee);
  } catch (err) {
    return next(err);
  }
});