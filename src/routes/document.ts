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


