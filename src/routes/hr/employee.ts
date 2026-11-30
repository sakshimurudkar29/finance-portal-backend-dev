import { Router } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { prisma } from "../../lib/prisma";
import { generateCSV } from "../../utils/csv";

export const employeeRouter = Router();

const createEmployeeSchema = z.object({
  name: z.string(),
  email: z.string().email(),
  password: z.string(),
  roleId: z.string(),
  designation: z.string(),
  department: z.string(),
  joinDate: z.string(),
  salary: z.number().optional().default(0),
});

const updateEmployeeSchema = z.object({
  name: z.string().optional(),
  email: z.string().email().optional(),
  designation: z.string().optional(),
  department: z.string().optional(),
  joinDate: z.string().optional(),
  salary: z.number().optional(),
});




/**
 * @openapi
 * /hr/employees/create:
 *   post:
 *     tags: [HR]
 *     summary: Create employee
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - email
 *               - password
 *               - roleId
 *               - designation
 *               - department
 *               - joinDate
 *               - salary
 *             properties:
 *               name:
 *                 type: string
 *               email:
 *                 type: string
 *               password:
 *                 type: string
 *               roleId:
 *                 type: string
 *               designation:
 *                 type: string
 *               department:
 *                 type: string
 *               joinDate:
 *                 type: string
 *               salary:
 *                 type: number
 *     responses:
 *       201:
 *         description: Employee created successfully
 *       409:
 *         description: Email already exists
 */
// POST /hr/employees/create
employeeRouter.post(["/create", "/"], async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
const input = createEmployeeSchema.parse(req.body);

const existingUser = await prisma.user.findUnique({
  where: {
    email: input.email,
  },
});

if (existingUser) {
  return res.status(409).json({
    message: "Email already exists",
  });
}


const hashedPassword = await bcrypt.hash(input.password, 10);

const employee = await prisma.$transaction(async (transaction) => {
  const user = await transaction.user.create({
    data: {
      name: input.name,
      email: input.email,
      password: hashedPassword,
      roleId: input.roleId,
      designation: input.designation,
      organizationId,
    },
  });

  await transaction.organizationMembership.create({
    data: {
      organizationId,
      userId: user.id,
      roleId: input.roleId,
    },
  });

  return transaction.employee.create({
    data: {
      organizationId,
      userId: user.id,
      department: input.department,
      joinDate: new Date(input.joinDate),
      salary: input.salary,
    },
    include: {
      user: true,
    },
  });
});

return res.status(201).json(employee);
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /hr/employees/get-employees:
 *   get:
 *     tags: [HR]
 *     summary: Get all employees
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Employees fetched successfully
 */
// GET /hr/employees/get-employees
employeeRouter.get(["/get-employees", "/"], async (req, res, next) => {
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


/**
 * @openapi
 * /hr/employees/get-employee/{id}:
 *   get:
 *     tags: [HR]
 *     summary: Get employee by id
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
 *         description: Employee fetched successfully
 *       404:
 *         description: Employee not found
 */
// GET /hr/employees/get-employee/:id
employeeRouter.get(["/get-employee/:id", "/:id"], async (req, res, next) => {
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


/**
 * @openapi
 * /hr/employees/update-employee/{id}:
 *   patch:
 *     tags: [HR]
 *     summary: Update employee
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: false
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               department:
 *                 type: string
 *               joinDate:
 *                 type: string
 *               salary:
 *                 type: number
 *     responses:
 *       200:
 *         description: Employee updated successfully
 *       404:
 *         description: Employee not found
 */
// PATCH /hr/employees/update-employee/:id
employeeRouter.patch(["/update-employee/:id", "/:id"], async (req, res, next) => {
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

/**
 * @openapi
 * /hr/employees/export:
 *   get:
 *     tags: [HR]
 *     summary: Export employees as CSV
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: CSV file
 */
employeeRouter.get("/export", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;

    const employees = await prisma.employee.findMany({
      where: {
        organizationId,
      },
      include: {
        user: true,
      },
    });

    const formatted = employees.map((employee) => ({
      id: employee.id,
      name: employee.user.name,
      email: employee.user.email,
      department: employee.department,
      joinDate: employee.joinDate.toISOString(),
      salary: employee.salary,
      createdAt: employee.createdAt.toISOString(),
    }));

    if (formatted.length === 0) {
      const emptyCSV =
        "id,name,email,department,joinDate,salary,createdAt\n";

      res.header("Content-Type", "text/csv");
      res.attachment(`employees-${Date.now()}.csv`);

      return res.send(emptyCSV);
    }

    const csv = generateCSV(formatted);

    res.header("Content-Type", "text/csv");
    res.attachment(`employees-${Date.now()}.csv`);

    return res.send(csv);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /hr/employees/delete-employee/{id}:
 *   delete:
 *     tags: [HR]
 *     summary: Delete employee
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
 *         description: Employee deleted successfully
 *       404:
 *         description: Employee not found
 */
employeeRouter.delete(["/delete-employee/:id", "/:id"], async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const { id } = req.params;

    const employee = await prisma.employee.findFirst({
      where: {
        id,
        organizationId,
      },
    });

    if (!employee) {
      return res.status(404).json({
        message: "Employee not found",
      });
    }

    await prisma.employee.delete({
      where: { id },
    });

    return res.status(200).json({
      message: "Employee deleted successfully",
    });
  } catch (err) {
    return next(err);
  }
});
