import { Request } from "express";
import multer from "multer";
import path from "path";

import { AppError } from "../shared/error";

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB

const storage = multer.memoryStorage();

const ALLOWED_EXTENSIONS = new Set([
  ".csv",
  ".xlsx",
  ".xls",
  ".pdf",
  ".docx",
  ".txt",
  ".ppt",
  ".pptx",
  ".png",
  ".jpg",
  ".jpeg",
]);

const ALLOWED_MIME_TYPES = new Set([
  "text/csv",
  "application/vnd.ms-excel",
  "application/csv",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/octet-stream",
  "application/pdf",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "image/png",
  "image/jpeg",
  "image/jpg",
]);

export const upload = multer({
  storage,

  limits: {
    fileSize: MAX_FILE_SIZE,
    files: 1,
  },

  fileFilter: (
    _req: Express.Request,
    file: Express.Multer.File,
    cb: (error: Error | null, acceptFile?: boolean) => void
  ) => {
    const extension = path
      .extname(file.originalname)
      .toLowerCase();

    const isValidExtension = ALLOWED_EXTENSIONS.has(extension);
    const isValidMimeType = ALLOWED_MIME_TYPES.has(file.mimetype);

    if (isValidExtension || isValidMimeType) {
      cb(null, true);
      return;
    }

    cb(
      AppError.badRequest(
        "Only CSV, XLSX, XLS, PDF, PPT, and image files are allowed."
      )
    );
  },
});