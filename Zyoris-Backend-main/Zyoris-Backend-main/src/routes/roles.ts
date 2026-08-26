import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";

export const rolesRouter = Router();

const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(10),
});

const EXCLUDED_ROLES = ["CEO", "CFO"];
const ORG_OWNER_ROLES = ["CEO", "CFO"];

/**
 * @openapi
 * /roles/get-roles:
 *   get:
 *     tags: [Roles]
 *     summary: List roles with pagination (excludes CEO and CFO)
 *     security: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           minimum: 1
 *         required: false
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           minimum: 1
 *           maximum: 100
 *         required: false
 *     responses:
 *       200:
 *         description: Paginated role list
 */
rolesRouter.get("/get-roles", async (req, res, next) => {
  try {
    const { page, limit } = paginationSchema.parse(req.query);
    const skip = (page - 1) * limit;

    const [roles, total] = await Promise.all([
      prisma.role.findMany({
        where: {
          name: { notIn: EXCLUDED_ROLES },
        },
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
      }),
      prisma.role.count({
        where: {
          name: { notIn: EXCLUDED_ROLES },
        },
      }),
    ]);

    const totalPages = Math.ceil(total / limit);

    return res.json({
      data: roles,
      pagination: {
        page,
        limit,
        total,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /roles/get-org-owner-roles:
 *   get:
 *     tags: [Roles]
 *     summary: List org owner roles (CEO and CFO only) — used for organization creation
 *     security: []
 *     responses:
 *       200:
 *         description: CEO and CFO roles
 */
rolesRouter.get("/get-org-owner-roles", async (req, res, next) => {
  try {
    const roles = await prisma.role.findMany({
      where: {
        name: { in: ORG_OWNER_ROLES },
      },
      orderBy: { createdAt: "asc" },
    });

    return res.json({ data: roles });
  } catch (err) {
    return next(err);
  }
});