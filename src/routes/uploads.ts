import { Router } from "express";
import multer from "multer";
import type { Request } from "express";
import { z } from "zod";
import { randomUUID } from "crypto";
import { prisma } from "../lib/prisma";
import { uploadFileToS3, getS3SignedDownloadUrl } from "../lib/s3";
import { processUploadedFile } from "../services/uploadProcessorService";
import { AppError, ErrorCode } from "../shared/error";
import { logger } from "../shared/logger";
import { ProjectContainerService } from "../services/projectContainer.service";
import { ProjectMemberRole } from "@prisma/client";
import { ingestNotificationEvent } from "../services/notification/eventIngestion.service";

export const uploadsRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 20 * 1024 * 1024 },
  fileFilter: (
    _req: Request,
    file: Express.Multer.File,
    cb: (error: Error | null, acceptFile?: boolean) => void,
  ) => {
    const allowed = [
      "text/csv",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/pdf",
    ];
    const name  = file.originalname.toLowerCase();
    const byExt = name.endsWith(".csv") || name.endsWith(".xls") ||
                  name.endsWith(".xlsx") || name.endsWith(".docx") ||
                  name.endsWith(".pdf");

    if (allowed.includes(file.mimetype) || byExt) {
      cb(null, true);
    } else {
      cb(new Error("Unsupported file type. Please upload CSV, XLS, XLSX, DOCX, or PDF."));
    }
  },
});

const listSchema = z.object({
  page:  z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(10),
});

/**
 * @openapi
 * /uploads/file:
 *   post:
 *     tags: [Uploads]
 *     summary: Upload a CSV, Excel, or Word file. Auto-detects lead or analytics data.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [file]
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       202:
 *         description: File accepted — processing started
 *       400:
 *         description: No file or unsupported type
 */
uploadsRouter.post("/file", upload.single("file"), async (req, res, next) => {
  try {
    const user           = req.user!;
    const organizationId = user.organizationId!;
    const file           = (req as any).file as Express.Multer.File | undefined;

    if (!file) {
      return next(AppError.badRequest("No file uploaded. Please attach a CSV, Excel, or Word file."));
    }

    const { s3Key, s3Url } = await uploadFileToS3(
      file.buffer,
      file.originalname,
      file.mimetype,
      organizationId,
    );
    const downloadUrl = await getS3SignedDownloadUrl(s3Key);

    const fileUploadId = randomUUID();
    const fileUpload = await prisma.fileUpload.create({
      data: {
        id:             fileUploadId,
        organizationId,
        uploadedById:   user.userId,
        fileName:       file.originalname,
        fileType:       file.originalname.split(".").pop()?.toLowerCase() ?? "unknown",
        fileSize:       file.size,
        s3Key,
        s3Url,
        detectedType:   "unknown",
        status:         "PROCESSING",
      },
    });

    res.status(202).json({
      fileUploadId:  fileUpload.id,
      fileName:      fileUpload.fileName,
      fileSize:      fileUpload.fileSize,
      s3Url:         downloadUrl,
      downloadUrl,
      status:        "PROCESSING",
      message:       "File uploaded successfully. Processing has started — check /uploads/:id for results.",
    });

    processUploadedFile({
      buffer:         file.buffer,
      mimeType:       file.mimetype,
      fileName:       file.originalname,
      organizationId,
      uploadedById:   user.userId,
      fileUploadId:   fileUpload.id,
    })
      .then(async (result) => {
        await prisma.fileUpload.update({
          where: { id: fileUpload.id },
          data: {
            status:       "DONE",
            detectedType: result.detectedType,
            rowsTotal:    result.rowsTotal,
            leadsCreated: result.leadsCreated,
            rowsIngested: result.rowsIngested,
            processedAt:  new Date(),
          },
        });
        logger.info({ fileUploadId: fileUpload.id, result }, "File processing complete");

        await ingestNotificationEvent({
          eventId: `file-processed-${fileUpload.id}-${Date.now()}`,
          organizationId,
          eventType: "FILE.PROCESSED",
          aggregateType: "DOCUMENT",
          aggregateId: fileUpload.id,
          idempotencyKey: `file-processed-${organizationId}-${fileUpload.id}`,
          payload: {
            fileUploadId: fileUpload.id,
            fileName: file.originalname,
            detectedType: result.detectedType,
            rowsTotal: result.rowsTotal,
            leadsCreated: result.leadsCreated,
            rowsIngested: result.rowsIngested,
          },
          priority: "normal",
        }).catch((e) => logger.warn({ err: e?.message }, "Failed to ingest FILE.PROCESSED notification"));
      })
      .catch(async (err) => {
        const errorMsg = err instanceof Error ? err.message : "Unknown error";
        await prisma.fileUpload.update({
          where: { id: fileUpload.id },
          data: {
            status:       "FAILED",
            errorMessage: errorMsg,
            processedAt:  new Date(),
          },
        });
        logger.error({ fileUploadId: fileUpload.id, err }, "File processing failed");

        await ingestNotificationEvent({
          eventId: `file-failed-${fileUpload.id}-${Date.now()}`,
          organizationId,
          eventType: "FILE.FAILED",
          aggregateType: "DOCUMENT",
          aggregateId: fileUpload.id,
          idempotencyKey: `file-failed-${organizationId}-${fileUpload.id}`,
          payload: {
            fileUploadId: fileUpload.id,
            fileName: file.originalname,
            errorMessage: errorMsg,
          },
          priority: "high",
        }).catch((e) => logger.warn({ err: e?.message }, "Failed to ingest FILE.FAILED notification"));
      });

  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /uploads/{fileUploadId}:
 *   get:
 *     tags: [Uploads]
 *     summary: Get the status and result of a file upload
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: fileUploadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Upload record with processing result
 *       404:
 *         description: Upload not found
 */
uploadsRouter.get("/:fileUploadId", async (req, res, next) => {
  try {
    const { fileUploadId } = req.params;
    const organizationId   = req.user!.organizationId!;

    const fileUpload = await prisma.fileUpload.findFirst({
      where: { id: fileUploadId, organizationId },
    });

    if (!fileUpload) {
      return next(AppError.notFound("File upload not found.", ErrorCode.NOT_FOUND));
    }

    if (fileUpload.projectId) {
      await ProjectContainerService.validateProjectAccess(
        organizationId,
        fileUpload.projectId,
        req.user!.userId,
        req.user!.role,
        ProjectMemberRole.VIEWER
      );
    }

    const downloadUrl = await getS3SignedDownloadUrl(fileUpload.s3Key);

    return res.json({
      ...fileUpload,
      s3Url: downloadUrl,
      downloadUrl,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /uploads/{fileUploadId}/download:
 *   get:
 *     tags: [Uploads]
 *     summary: Get a temporary signed download URL for an uploaded file
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: fileUploadId
 *         required: true
 *         schema:
 *           type: string
 *     responses:
 *       200:
 *         description: Temporary signed URL
 *       404:
 *         description: Upload not found
 */
uploadsRouter.get("/:fileUploadId/download", async (req, res, next) => {
  try {
    const { fileUploadId } = req.params;
    const organizationId = req.user!.organizationId!;

    const fileUpload = await prisma.fileUpload.findFirst({
      where: { id: fileUploadId, organizationId },
      select: {
        id:       true,
        fileName: true,
        s3Key:    true,
        projectId: true,
      },
    });

    if (!fileUpload) {
      return next(AppError.notFound("File upload not found.", ErrorCode.NOT_FOUND));
    }

    if (fileUpload.projectId) {
      await ProjectContainerService.validateProjectAccess(
        organizationId,
        fileUpload.projectId,
        req.user!.userId,
        req.user!.role,
        ProjectMemberRole.VIEWER
      );
    }

    const downloadUrl = await getS3SignedDownloadUrl(fileUpload.s3Key);

    return res.json({
      fileUploadId: fileUpload.id,
      fileName: fileUpload.fileName,
      downloadUrl,
      expiresInSeconds: 15 * 60,
    });
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /uploads:
 *   get:
 *     tags: [Uploads]
 *     summary: List all file uploads for the organisation
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: page
 *         schema:
 *           type: integer
 *       - in: query
 *         name: limit
 *         schema:
 *           type: integer
 *     responses:
 *       200:
 *         description: Paginated upload list
 */
uploadsRouter.get("/", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId!;
    const { page, limit } = listSchema.parse(req.query);
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      prisma.fileUpload.findMany({
        where:   { organizationId },
        skip,
        take:    limit,
        orderBy: { createdAt: "desc" },
        select: {
          id:           true,
          fileName:     true,
          fileType:     true,
          fileSize:     true,
          s3Key:        true,
          s3Url:        true,
          detectedType: true,
          status:       true,
          rowsTotal:    true,
          leadsCreated: true,
          rowsIngested: true,
          errorMessage: true,
          processedAt:  true,
          createdAt:    true,
          uploadedById: true,
        },
      }),
      prisma.fileUpload.count({ where: { organizationId } }),
    ]);

    const dataWithSignedUrls = await Promise.all(
      data.map(async (item: (typeof data)[number]) => {
        const downloadUrl = await getS3SignedDownloadUrl(item.s3Key);
        const { s3Key, ...rest } = item;
        return {
          ...rest,
          s3Url: downloadUrl,
          downloadUrl,
        };
      }),
    );

    const totalPages = Math.max(1, Math.ceil(total / limit));

    return res.json({
      data: dataWithSignedUrls,
      pagination: {
        page, limit, total, totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1,
      },
    });
  } catch (err) {
    return next(err);
  }
});
