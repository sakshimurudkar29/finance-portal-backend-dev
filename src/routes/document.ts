import { Router } from "express";
import { prisma } from "../lib/prisma";
import {
  getS3SignedDownloadUrl,
  uploadFileToS3,
} from "../lib/s3";
import multer from "multer";
import { randomUUID } from "crypto";
import { AppError } from "../shared/error";


export const documentRouter = Router();


const upload = multer({
  storage: multer.memoryStorage(),
});

/**
 * @openapi
 * /documents/upload:
 *   post:
 *     tags:
 *       - Documents
 *     summary: Upload document
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *               clientId:
 *                 type: string
 *     responses:
 *       201:
 *         description: Document uploaded successfully
 */
documentRouter.post("/upload", upload.single("file"), async (req, res, next) => {
  try {
    const file = req.file;

    if (!file) {
      return res.status(400).json({
        message: "No file uploaded",
      });
    }

    const clientId = req.body.clientId
      ? String(req.body.clientId)
      : undefined;

    if (clientId) {
      const client = await prisma.client.findFirst({
        where: {
          id: clientId,
          organizationId: req.user!.organizationId!,
        },
      });

      if (!client) {
        throw AppError.badRequest("Invalid clientId.");
      }
    }

    const { s3Key, s3Url } = await uploadFileToS3(
      file.buffer,
      file.originalname,
      file.mimetype,
      req.user!.organizationId!
    );

    const document = await prisma.fileUpload.create({
  data: {
    id: randomUUID(),
    organizationId: req.user!.organizationId!,
    uploadedById: req.user!.userId,
    clientId,
    fileName: file.originalname,
    fileType: file.mimetype,
    fileSize: file.size,
    s3Key,
    s3Url,
    status: "DONE",

    detectedType: "unknown", // add this
  },
});

    return res.status(201).json(document);
  } catch (err) {
    return next(err);
  }
});
/**
 * @openapi
 * /documents/get-documents:
 *   get:
 *     tags:
 *       - Documents
 *     summary: Get all documents
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Documents fetched successfully
 */
documentRouter.get("/get-documents", async (req, res, next) => {
  try {
    const documents = await prisma.fileUpload.findMany({
      where: {
        organizationId: req.user!.organizationId!,
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    return res.json(documents);
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /documents/download/{id}:
 *   get:
 *     tags:
 *       - Documents
 *     summary: Download document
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
 *         description: Download URL generated
 */
documentRouter.get("/download/:id", async (req, res, next) => {
  try {
    const file = await prisma.fileUpload.findFirst({
      where: {
        id: req.params.id,
        organizationId: req.user!.organizationId!,
      },
    });

    if (!file) {
      return res.status(404).json({
        message: "Document not found",
      });
    }

    const downloadUrl = await getS3SignedDownloadUrl(file.s3Key);

    return res.json({
      downloadUrl,
    });
  } catch (err) {
    return next(err);
  }
});


/**
 * @openapi
 * /documents/delete/{id}:
 *   delete:
 *     tags:
 *       - Documents
 *     summary: Delete document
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
 *         description: Document deleted successfully
 */
documentRouter.delete("/delete/:id", async (req, res, next) => {
  try {
    await prisma.fileUpload.delete({
      where: {
        id: req.params.id,
      },
    });

    return res.json({
      success: true,
    });
  } catch (err) {
    return next(err);
  }
});

/**
 * @openapi
 * /documents/{id}/link:
 *   patch:
 *     tags:
 *       - Documents
 *     summary: Link a document to an entity (LEAD, DEAL, or PROJECT)
 *     description: |
 *       Attaches a document to a CRM entity so it can be shown in that entity's
 *       context. The document and the target entity must both belong to the
 *       authenticated user's organization.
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
 *             required: [entityType, entityId]
 *             properties:
 *               entityType:
 *                 type: string
 *                 enum: [LEAD, DEAL, PROJECT]
 *               entityId:
 *                 type: string
 *     responses:
 *       200:
 *         description: Document linked to entity
 *       400:
 *         description: Invalid entity type or entity not found in organization
 *       404:
 *         description: Document not found
 */
documentRouter.patch("/:id/link", async (req, res, next) => {
  try {
    const organizationId = req.user!.organizationId;
    if (!organizationId) {
      return next(AppError.badRequest("Organization ID missing"));
    }

    const { id } = req.params;
    const { entityType, entityId } = req.body;

    const allowedTypes = ["LEAD", "DEAL", "PROJECT"];
    if (!allowedTypes.includes(entityType)) {
      return next(AppError.badRequest("Invalid entityType. Must be LEAD, DEAL, or PROJECT."));
    }
    if (!entityId || typeof entityId !== "string") {
      return next(AppError.badRequest("entityId is required"));
    }

    // The document must belong to the current organization.
    const document = await prisma.fileUpload.findFirst({
      where: { id, organizationId },
    });

    if (!document) {
      return next(AppError.notFound("Document not found"));
    }

    // The target entity must exist and belong to the same organization.
    let entityExists = false;
    if (entityType === "LEAD") {
      entityExists = !!(await prisma.lead.findFirst({
        where: { id: entityId, organizationId },
        select: { id: true },
      }));
    } else if (entityType === "DEAL") {
      entityExists = !!(await prisma.deal.findFirst({
        where: { id: entityId, organizationId },
        select: { id: true },
      }));
    } else if (entityType === "PROJECT") {
      entityExists = !!(await prisma.project.findFirst({
        where: { id: entityId, organizationId },
        select: { id: true },
      }));
    }

    if (!entityExists) {
      return next(AppError.badRequest(`${entityType} with id ${entityId} not found in this organization`));
    }

    const updated = await prisma.fileUpload.update({
      where: { id },
      data: { entityType, entityId },
    });

    return res.json(updated);
  } catch (err) {
    return next(err);
  }
});


