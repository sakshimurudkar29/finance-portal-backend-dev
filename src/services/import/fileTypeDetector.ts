import path from "path";
import { AppError } from "../../shared/error";

export type DetectedFileType =
  | "csv"
  | "xlsx"
  | "xls"
  | "docx"
  | "doc"
  | "pdf"
  | "txt"
  | "pptx"
  | "ppt"
  | "png"
  | "jpeg";

export interface FileTypeDetectionResult {
  type: DetectedFileType;
  extension: string;
  mime: string;
  isEncrypted: boolean;
}

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff]);

function isLikelyTextBuffer(buffer: Buffer): boolean {
  if (buffer.length === 0) return false;
  const sampleSize = Math.min(buffer.length, 1024);
  let nullCount = 0;
  for (let i = 0; i < sampleSize; i++) {
    const byte = buffer[i];
    if (byte === 0x00) {
      nullCount++;
    }
  }
  return nullCount === 0;
}

export function detectFileType(
  buffer: Buffer,
  originalName: string = "",
  declaredMime: string = ""
): FileTypeDetectionResult {
  if (!buffer || buffer.length === 0) {
    throw AppError.badRequest("Uploaded file is empty.");
  }

  const extFromName = path.extname(originalName).toLowerCase().replace(".", "");
  const lowerMime = declaredMime.toLowerCase();

  const pdfHeaderIndex = buffer.indexOf("%PDF-");
  if (pdfHeaderIndex !== -1 && pdfHeaderIndex < 1024) {
    const sampleAscii = buffer.toString("binary");
    const isEncrypted = /\/Encrypt\s+(\d+\s+\d+\s+R|<<)/i.test(sampleAscii);
    if (isEncrypted) {
      throw AppError.badRequest(
        "The PDF file is encrypted or password-protected. Please upload an unprotected file."
      );
    }

    return {
      type: "pdf",
      extension: "pdf",
      mime: "application/pdf",
      isEncrypted: false,
    };
  }

  if (buffer.length >= 4 && buffer.slice(0, 4).equals(ZIP_MAGIC)) {
    if (buffer.length >= 8 && (buffer[6] & 0x01) !== 0) {
      throw AppError.badRequest(
        "The file is encrypted or password-protected. Please upload an unprotected file."
      );
    }

    const hasXl = buffer.includes(Buffer.from("xl/")) || buffer.includes(Buffer.from("spreadsheetml"));
    const hasWord = buffer.includes(Buffer.from("word/")) || buffer.includes(Buffer.from("wordprocessingml"));
    const hasPpt = buffer.includes(Buffer.from("ppt/")) || buffer.includes(Buffer.from("presentationml"));

    if (hasXl || extFromName === "xlsx" || lowerMime.includes("spreadsheetml")) {
      return {
        type: "xlsx",
        extension: "xlsx",
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        isEncrypted: false,
      };
    }

    if (hasWord || extFromName === "docx" || lowerMime.includes("wordprocessingml")) {
      return {
        type: "docx",
        extension: "docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        isEncrypted: false,
      };
    }

    if (hasPpt || extFromName === "pptx" || lowerMime.includes("presentationml")) {
      return {
        type: "pptx",
        extension: "pptx",
        mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        isEncrypted: false,
      };
    }

    if (extFromName === "xlsx") {
      return {
        type: "xlsx",
        extension: "xlsx",
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        isEncrypted: false,
      };
    }
    if (extFromName === "docx") {
      return {
        type: "docx",
        extension: "docx",
        mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        isEncrypted: false,
      };
    }
  }

  if (buffer.length >= 8 && buffer.slice(0, 8).equals(OLE2_MAGIC)) {
    if (extFromName === "doc" || lowerMime.includes("msword")) {
      return {
        type: "doc",
        extension: "doc",
        mime: "application/msword",
        isEncrypted: false,
      };
    }

    if (extFromName === "ppt" || lowerMime.includes("ms-powerpoint")) {
      return {
        type: "ppt",
        extension: "ppt",
        mime: "application/vnd.ms-powerpoint",
        isEncrypted: false,
      };
    }

    return {
      type: "xls",
      extension: "xls",
      mime: "application/vnd.ms-excel",
      isEncrypted: false,
    };
  }

  if (buffer.length >= 4 && buffer.slice(0, 4).equals(PNG_MAGIC)) {
    return {
      type: "png",
      extension: "png",
      mime: "image/png",
      isEncrypted: false,
    };
  }

  if (buffer.length >= 3 && buffer.slice(0, 3).equals(JPEG_MAGIC)) {
    return {
      type: "jpeg",
      extension: "jpeg",
      mime: "image/jpeg",
      isEncrypted: false,
    };
  }

  if (isLikelyTextBuffer(buffer)) {
    if (extFromName === "txt" || lowerMime === "text/plain") {
      return {
        type: "txt",
        extension: "txt",
        mime: "text/plain",
        isEncrypted: false,
      };
    }

    return {
      type: "csv",
      extension: "csv",
      mime: "text/csv",
      isEncrypted: false,
    };
  }

  throw AppError.badRequest(
    `Unsupported or corrupted file format (${originalName || "uploaded file"}). Supported formats are CSV, Excel (.xlsx, .xls), Word (.docx), and PDF.`
  );
}
