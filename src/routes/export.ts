import { Router, Request, Response, NextFunction } from "express";
import { AttachmentTargetType } from "@prisma/client";
import { AppError } from "../shared/error";
import { ExportService } from "../services/export/export.service";
import {
  exportRequestSchema,
  ExportFormatEnum,
} from "../validators/attachment.validator";

export const exportRouter = Router();

/**
 * @openapi
 * /exports:
 *   post:
 *     tags: [Exports]
 *     summary: Generate an object-aware export (CSV, XLSX, Markdown, HTML, PDF)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: "#/components/schemas/ExportRequest"
 *     responses:
 *       200:
 *         description: Export file stream/buffer
 *         content:
 *           application/octet-stream:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         description: Invalid request parameters
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Target entity not found
 */
exportRouter.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const body = exportRequestSchema.parse(req.body);
    const result = await ExportService.exportEntity(
      organizationId,
      body,
      req.user!.userId,
      req.user?.role
    );

    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.setHeader("Content-Length", result.buffer.length);

    return res.send(result.buffer);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /exports/{entityType}/{entityId}:
 *   get:
 *     tags: [Exports]
 *     summary: Export a target entity via GET
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: entityType
 *         required: true
 *         schema:
 *           $ref: "#/components/schemas/AttachmentTargetType"
 *       - in: path
 *         name: entityId
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: format
 *         schema:
 *           type: string
 *           enum: [csv, xlsx, markdown, html, pdf]
 *           default: markdown
 *       - in: query
 *         name: includeAttachments
 *         schema:
 *           type: boolean
 *           default: true
 *       - in: query
 *         name: includeChildren
 *         schema:
 *           type: boolean
 *           default: true
 *       - in: query
 *         name: includeActivities
 *         schema:
 *           type: boolean
 *           default: false
 *       - in: query
 *         name: includeComments
 *         schema:
 *           type: boolean
 *           default: false
 *     responses:
 *       200:
 *         description: Export file stream/buffer
 *         content:
 *           application/octet-stream:
 *             schema:
 *               type: string
 *               format: binary
 *       400:
 *         description: Invalid parameters
 *       403:
 *         description: Forbidden
 *       404:
 *         description: Target entity not found
 */
exportRouter.get("/:entityType/:entityId", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const rawType = (req.params.entityType || "").toUpperCase();
    if (!["PAGE", "TASK", "PROJECT"].includes(rawType)) {
      return next(AppError.badRequest("Invalid entityType. Must be PAGE, TASK, or PROJECT"));
    }
    const entityType = rawType as AttachmentTargetType;
    const entityId = req.params.entityId;

    const formatQuery = (req.query.format as string || "markdown").toLowerCase();
    const format = ExportFormatEnum.parse(formatQuery);

    const options = {
      includeAttachments: req.query.includeAttachments !== "false",
      includeChildren: req.query.includeChildren !== "false",
      includeActivities: req.query.includeActivities === "true",
      includeComments: req.query.includeComments === "true",
    };

    const result = await ExportService.exportEntity(
      organizationId,
      {
        entityType,
        entityId,
        format,
        options,
      },
      req.user!.userId,
      req.user?.role
    );

    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.setHeader("Content-Length", result.buffer.length);

    return res.send(result.buffer);
  } catch (err) {
    return next(err);
  }
});

