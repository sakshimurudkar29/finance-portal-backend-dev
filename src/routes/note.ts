import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AppError } from "../shared/error";

export const noteRouter = Router();

const createNoteSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().max(100_000).optional().default(""),
  color: z.string().trim().max(32).optional().nullable(),
  isPinned: z.boolean().optional().default(false),
});

const updateNoteSchema = createNoteSchema.partial();

function ownerScope(user: { userId: string; organizationId?: string | null }) {
  if (!user.organizationId) throw AppError.badRequest("Organization ID missing");
  return { organizationId: user.organizationId, userId: user.userId };
}

/**
 * @openapi
 * /notes:
 *   get:
 *     tags: [Notes]
 *     summary: List the current user's notes
 *     security: [{ bearerAuth: [] }]
 *     responses:
 *       200:
 *         description: Notes ordered by pinned status and last update.
 *       401: { description: Authentication required }
 */
noteRouter.get("/", async (req, res, next) => {
  try {
    const notes = await prisma.note.findMany({
      where: ownerScope(req.user!),
      orderBy: [{ isPinned: "desc" }, { updatedAt: "desc" }],
    });
    return res.json({ data: notes });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /notes:
 *   post:
 *     tags: [Notes]
 *     summary: Create a note
 *     security: [{ bearerAuth: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [title]
 *             properties:
 *               title: { type: string, maxLength: 200 }
 *               content: { type: string }
 *               color: { type: string, nullable: true }
 *               isPinned: { type: boolean }
 *     responses:
 *       201: { description: Note created }
 *       400: { description: Invalid request body }
 */
noteRouter.post("/", async (req, res, next) => {
  try {
    const note = await prisma.note.create({
      data: { ...ownerScope(req.user!), ...createNoteSchema.parse(req.body) },
    });
    return res.status(201).json(note);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /notes/{id}:
 *   get:
 *     tags: [Notes]
 *     summary: Get one note
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
 *     responses:
 *       200: { description: Note found }
 *       404: { description: Note not found }
 */
noteRouter.get("/:id", async (req, res, next) => {
  try {
    const note = await prisma.note.findFirst({
      where: { id: req.params.id, ...ownerScope(req.user!) },
    });
    if (!note) return next(AppError.notFound("Note not found"));
    return res.json(note);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /notes/{id}:
 *   patch:
 *     tags: [Notes]
 *     summary: Update a note
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               title: { type: string }
 *               content: { type: string }
 *               color: { type: string, nullable: true }
 *               isPinned: { type: boolean }
 *     responses:
 *       200: { description: Note updated }
 *       404: { description: Note not found }
 */
noteRouter.patch("/:id", async (req, res, next) => {
  try {
    const scope = ownerScope(req.user!);
    const note = await prisma.note.findFirst({ where: { id: req.params.id, ...scope }, select: { id: true } });
    if (!note) return next(AppError.notFound("Note not found"));
    return res.json(await prisma.note.update({ where: { id: note.id }, data: updateNoteSchema.parse(req.body) }));
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /notes/{id}:
 *   delete:
 *     tags: [Notes]
 *     summary: Delete a note
 *     security: [{ bearerAuth: [] }]
 *     parameters: [{ in: path, name: id, required: true, schema: { type: string } }]
 *     responses:
 *       200: { description: Note deleted }
 *       404: { description: Note not found }
 */
noteRouter.delete("/:id", async (req, res, next) => {
  try {
    const scope = ownerScope(req.user!);
    const note = await prisma.note.findFirst({ where: { id: req.params.id, ...scope }, select: { id: true } });
    if (!note) return next(AppError.notFound("Note not found"));
    await prisma.note.delete({ where: { id: note.id } });
    return res.json({ success: true, message: "Note deleted successfully" });
  } catch (err) {
    return next(err);
  }
});
