import { Router, Request, Response, NextFunction } from "express";
import { AppError } from "../shared/error";
import { AttachmentService } from "../services/attachment/attachment.service";
import {
  createAttachmentSchema,
  listAttachmentsQuerySchema,
  updateAttachmentSchema,
  archiveAttachmentSchema,
} from "../validators/attachment.validator";

export const attachmentRouter = Router();

/**
 * @openapi
 * /attachments:
 *   post:
 *     tags: [Attachments]
 *     summary: Attach an existing FileUpload to a target entity (PROJECT, TASK, PAGE)
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [fileUploadId, entityType, entityId]
 *             properties:
 *               fileUploadId: { type: string, example: "cuid123" }
 *               entityType: { $ref: "#/components/schemas/AttachmentTargetType" }
 *               entityId: { type: string, example: "cuid456" }
 *               projectId: { type: string, nullable: true }
 *               taskId: { type: string, nullable: true }
 *               pageId: { type: string, nullable: true }
 *               metadata: { type: object }
 *     responses:
 *       201:
 *         description: Attachment created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 attachment: { $ref: "#/components/schemas/Attachment" }
 *       400:
 *         description: Inconsistent entityId/FK or invalid data
 *       403:
 *         description: Forbidden
 *       404:
 *         description: FileUpload or Target Entity not found
 *       409:
 *         description: File already attached
 */
attachmentRouter.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const body = createAttachmentSchema.parse(req.body);
    const attachment = await AttachmentService.attachFile(
      organizationId,
      body,
      req.user!.userId,
      req.user?.role
    );

    return res.status(201).json({
      success: true,
      attachment,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /attachments:
 *   get:
 *     tags: [Attachments]
 *     summary: List attachments with optional filtering and pagination
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: entityType
 *         schema:
 *           $ref: "#/components/schemas/AttachmentTargetType"
 *       - in: query
 *         name: entityId
 *         schema:
 *           type: string
 *       - in: query
 *         name: fileUploadId
 *         schema:
 *           type: string
 *       - in: query
 *         name: isArchived
 *         schema:
 *           type: boolean
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *           default: 1
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *           default: 20
 *     responses:
 *       200:
 *         description: List of attachments
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 attachments:
 *                   type: array
 *                   items: { $ref: "#/components/schemas/Attachment" }
 *                 pagination:
 *                   type: object
 *                   properties:
 *                     total: { type: integer }
 *                     page: { type: integer }
 *                     limit: { type: integer }
 *                     totalPages: { type: integer }
 */
attachmentRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const query = listAttachmentsQuerySchema.parse(req.query);
    const result = await AttachmentService.listAttachments(
      organizationId,
      query,
      req.user?.userId,
      req.user?.role
    );

    return res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /attachments/{id}:
 *   get:
 *     tags: [Attachments]
 *     summary: Get attachment details by ID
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
 *         description: Attachment details
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 attachment: { $ref: "#/components/schemas/Attachment" }
 *       404:
 *         description: Attachment not found
 */
attachmentRouter.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const attachment = await AttachmentService.getAttachmentById(
      organizationId,
      req.params.id,
      req.user?.userId,
      req.user?.role
    );

    return res.json({
      success: true,
      attachment,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /attachments/{id}:
 *   patch:
 *     tags: [Attachments]
 *     summary: Update attachment metadata
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               metadata: { type: object }
 *     responses:
 *       200:
 *         description: Attachment updated
 *       404:
 *         description: Attachment not found
 */
attachmentRouter.patch("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const body = updateAttachmentSchema.parse(req.body);
    const attachment = await AttachmentService.updateAttachment(
      organizationId,
      req.params.id,
      body,
      req.user!.userId,
      req.user?.role
    );

    return res.json({
      success: true,
      attachment,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /attachments/{id}:
 *   delete:
 *     tags: [Attachments]
 *     summary: Detach an attachment (strictly preserves underlying FileUpload and S3 asset)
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
 *         description: Attachment detached successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 message: { type: string }
 *                 attachmentId: { type: string }
 *                 fileUploadPreserved: { type: boolean, example: true }
 *       404:
 *         description: Attachment not found
 */
attachmentRouter.delete("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const result = await AttachmentService.detachAttachment(
      organizationId,
      req.params.id,
      req.user!.userId,
      req.user?.role
    );

    return res.json({
      success: true,
      ...result,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /attachments/{id}/archive:
 *   patch:
 *     tags: [Attachments]
 *     summary: Archive or unarchive an attachment (preserves underlying FileUpload and S3 asset)
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *     requestBody:
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               isArchived: { type: boolean, default: true }
 *     responses:
 *       200:
 *         description: Attachment archive status updated
 *       404:
 *         description: Attachment not found
 */
attachmentRouter.patch("/:id/archive", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const body = archiveAttachmentSchema.parse(req.body ?? {});
    const attachment = await AttachmentService.setArchiveStatus(
      organizationId,
      req.params.id,
      body.isArchived,
      req.user!.userId,
      req.user?.role
    );

    return res.json({
      success: true,
      attachment,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /attachments/{id}/download:
 *   get:
 *     tags: [Attachments]
 *     summary: Generate pre-authorized signed S3 download URL
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *       - in: query
 *         name: expiresIn
 *         schema:
 *           type: integer
 *           default: 900
 *     responses:
 *       200:
 *         description: Signed download URL generated
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 downloadUrl: { type: string }
 *                 expiresIn: { type: integer, example: 900 }
 *                 filename: { type: string }
 *                 mimeType: { type: string }
 *                 size: { type: integer }
 *       404:
 *         description: Attachment not found
 */
attachmentRouter.get("/:id/download", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const expiresIn = req.query.expiresIn ? Number(req.query.expiresIn) : 15 * 60;
    const downloadData = await AttachmentService.getDownloadUrl(
      organizationId,
      req.params.id,
      req.user?.userId,
      req.user?.role,
      expiresIn
    );

    return res.json({
      success: true,
      ...downloadData,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /attachments/{id}/preview:
 *   get:
 *     tags: [Attachments]
 *     summary: Get preview metadata and pre-authorized signed preview URL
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
 *         description: Preview metadata
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 preview: { $ref: "#/components/schemas/AttachmentPreview" }
 *       404:
 *         description: Attachment not found
 */
attachmentRouter.get("/:id/preview", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      return next(AppError.unauthorized("Authentication and organization context required"));
    }

    const preview = await AttachmentService.getPreviewMetadata(
      organizationId,
      req.params.id,
      req.user?.userId,
      req.user?.role
    );

    return res.json({
      success: true,
      preview,
    });
  } catch (err) {
    return next(err);
  }
});
