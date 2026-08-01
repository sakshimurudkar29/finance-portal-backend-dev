import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const settingRouter = Router();

const keySchema = z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9._-]+$/, "Invalid setting key");
// `z.unknown()` alone treats the property as optional in Zod. The refinement
// keeps JSON `null` valid while rejecting a request that omits `value`.
const valueSchema = z.object({
  value: z.unknown().refine((value) => value !== undefined, {
    message: "value is required",
  }),
});

function ownerScope(user: { userId: string; organizationId?: string | null }) {
  if (!user.organizationId) throw AppError.badRequest("Organization ID missing");
  return { organizationId: user.organizationId, userId: user.userId };
}

/**
 * @openapi
 * /settings:
 *   get:
 *     tags: [Settings]
 *     summary: List the current user's settings
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200: { description: Settings list }
 */
settingRouter.get("/", async (req, res, next) => {
  try {
    const settings = await prisma.userSetting.findMany({
      where: ownerScope(req.user!),
      select: { key: true, value: true, createdAt: true, updatedAt: true },
      orderBy: { key: "asc" },
    });
    return res.json({ data: settings });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /settings/{key}:
 *   get:
 *     tags: [Settings]
 *     summary: Get a setting by key
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: key, required: true, schema: { type: string } }]
 *     responses:
 *       200: { description: Setting found }
 *       404: { description: Setting not found }
 */
settingRouter.get("/:key", async (req, res, next) => {
  try {
    const key = keySchema.parse(req.params.key);
    const setting = await prisma.userSetting.findUnique({
      where: { organizationId_userId_key: { ...ownerScope(req.user!), key } },
      select: { key: true, value: true, createdAt: true, updatedAt: true },
    });
    if (!setting) return next(AppError.notFound("Setting not found"));
    return res.json(setting);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /settings/{key}:
 *   put:
 *     tags: [Settings]
 *     summary: Create or replace a setting
 *     description: Idempotent create-or-replace operation for frontend preferences.
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: key, required: true, schema: { type: string, pattern: '^[A-Za-z0-9._-]+$' } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [value]
 *             properties:
 *               value: { description: Any valid JSON value, nullable: true }
 *     responses:
 *       200: { description: Setting saved }
 *       400: { description: Invalid key or request body }
 */
// PUT is an idempotent create-or-replace operation, ideal for frontend preferences.
settingRouter.put("/:key", async (req, res, next) => {
  try {
    const key = keySchema.parse(req.params.key);
    const inputValue = valueSchema.parse(req.body).value;
    const value: Prisma.InputJsonValue | typeof Prisma.JsonNull = inputValue === null
      ? Prisma.JsonNull
      : inputValue as Prisma.InputJsonValue;
    const scope = ownerScope(req.user!);
    const setting = await prisma.userSetting.upsert({
      where: { organizationId_userId_key: { ...scope, key } },
      create: { ...scope, key, value },
      update: { value },
    });
    return res.json(setting);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /settings/{key}:
 *   delete:
 *     tags: [Settings]
 *     summary: Delete a setting
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: key, required: true, schema: { type: string } }]
 *     responses:
 *       200: { description: Setting deleted }
 *       404: { description: Setting not found }
 */
settingRouter.delete("/:key", async (req, res, next) => {
  try {
    const key = keySchema.parse(req.params.key);
    const result = await prisma.userSetting.deleteMany({ where: { ...ownerScope(req.user!), key } });
    if (result.count === 0) return next(AppError.notFound("Setting not found"));
    return res.json({ success: true, message: "Setting deleted successfully" });
  } catch (err) {
    return next(err);
  }
});
