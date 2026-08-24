<<<<<<< HEAD
import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import multer from "multer";

interface ErrorResponse {
  error: string;
  message: string;
  requestId: string;
  details?: unknown;
}

function mapPrismaError(err: Prisma.PrismaClientKnownRequestError): AppError {
  switch (err.code) {
    case "P2002": {
      const fields = (err.meta?.target as string[] | undefined)?.join(", ") ?? "field";
      return new AppError(
        ErrorCode.DB_UNIQUE_CONSTRAINT,
        `A record with this ${fields} already exists.`,
        409,
        { prismaCode: err.code, fields },
      );
    }
    case "P2025":
      return new AppError(
        ErrorCode.DB_RECORD_NOT_FOUND,
        "The requested record does not exist.",
        404,
        { prismaCode: err.code },
      );
    case "P2003":
      return new AppError(
        ErrorCode.DB_FOREIGN_KEY,
        "Operation failed due to a reference constraint.",
        400,
        { prismaCode: err.code },
      );
    case "P2011":
      return new AppError(
        ErrorCode.VALIDATION_ERROR,
        "A required field is missing.",
        400,
        { prismaCode: err.code },
      );
    default:
      return new AppError(
        ErrorCode.INTERNAL_ERROR,
        "A database error occurred.",
        500,
        { prismaCode: err.code },
      );
  }
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  const requestId: string = res.locals.requestId ?? "unknown";
  if (err instanceof ZodError) {
    logger.warn({ requestId, path: req.path, issues: err.issues }, "Request validation failed");

    const body: ErrorResponse = {
      error: ErrorCode.VALIDATION_ERROR,
      message: "Request validation failed. Please check the fields below.",
      requestId,
      details: err.issues.map((i) => ({
        field: i.path.join("."),
        message: i.message,
        code: i.code,
      })),
    };

    return res.status(400).json(body);
  }
  if (err instanceof multer.MulterError) {
    const multerError = err as Error & { code: string };
    logger.warn(
      {
        requestId,
        path: req.path,
        code: multerError.code,
      },
      "File upload validation failed"
    );

    let appError: AppError;

    switch (multerError.code) {
      case "LIMIT_FILE_SIZE":
        appError = AppError.badRequest(
          "Maximum file size is 10 MB."
        );
        break;

      case "LIMIT_FILE_COUNT":
        appError = AppError.badRequest(
          "Only one CSV file can be uploaded."
        );
        break;

      case "LIMIT_UNEXPECTED_FILE":
        appError = AppError.badRequest(
          "Unexpected upload field."
        );
        break;

      default:
        appError = AppError.badRequest(multerError.message);
        break;
    }

    return res.status(appError.statusCode).json({
      error: appError.code,
      message: appError.message,
      requestId,
      ...(appError.details ? { details: appError.details } : {}),
    } satisfies ErrorResponse);
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
     if (err.code === "P2022") {
    console.dir(err, { depth: null });
  }
    const appErr = mapPrismaError(err);

    logger.warn(
      { requestId, path: req.path, prismaCode: err.code, message: appErr.message },
      "Prisma known error",
    );

    const body: ErrorResponse = {
      error: appErr.code,
      message: appErr.message,
      requestId,
      ...(appErr.details ? { details: appErr.details } : {}),
    };

    return res.status(appErr.statusCode).json(body);
  }
  if (
    err instanceof Prisma.PrismaClientValidationError ||
    err instanceof Prisma.PrismaClientInitializationError
  ) {
    logger.error({ requestId, path: req.path, err }, "Prisma client error");

    return res.status(500).json({
      error: ErrorCode.INTERNAL_ERROR,
      message: "A database error occurred.",
      requestId,
    } satisfies ErrorResponse);
  }
  if (err instanceof AppError) {
    // Operational errors (expected) → warn; programming errors → error
    if (err.isOperational) {
      logger.warn({ requestId, path: req.path, code: err.code, message: err.message }, "App error");
    } else {
      logger.error({ requestId, path: req.path, err }, "Non-operational AppError");
    }
    if (err.statusCode === 429) {
      const retryAfter = (err.details as { retryAfter?: number } | undefined)?.retryAfter;
      if (retryAfter) res.setHeader("Retry-After", String(retryAfter));
    }

    const body: ErrorResponse = {
      error: err.code,
      message: err.message,
      requestId,
      ...(err.details ? { details: err.details } : {}),
    };

    return res.status(err.statusCode).json(body);
  }

  logger.error({ requestId, path: req.path, err }, "Unhandled error");

  //console.error("ERROR:", err);
  return res.status(500).json({
    error: ErrorCode.INTERNAL_ERROR,
    message: "An unexpected error occurred. Please try again or contact support.",
    requestId,
  } satisfies ErrorResponse);
}
=======
import { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { logger } from "../shared/logger";
import { AppError, ErrorCode } from "../shared/error";
import multer from "multer";

interface ErrorResponse {
  error: string;
  message: string;
  requestId: string;
  details?: unknown;
}

function mapPrismaError(err: Prisma.PrismaClientKnownRequestError): AppError {
  switch (err.code) {
    case "P2002": {
      const fields = (err.meta?.target as string[] | undefined)?.join(", ") ?? "field";
      return new AppError(
        ErrorCode.DB_UNIQUE_CONSTRAINT,
        `A record with this ${fields} already exists.`,
        409,
        { prismaCode: err.code, fields },
      );
    }
    case "P2025":
      return new AppError(
        ErrorCode.DB_RECORD_NOT_FOUND,
        "The requested record does not exist.",
        404,
        { prismaCode: err.code },
      );
    case "P2003":
      return new AppError(
        ErrorCode.DB_FOREIGN_KEY,
        "Operation failed due to a reference constraint.",
        400,
        { prismaCode: err.code },
      );
    case "P2011":
      return new AppError(
        ErrorCode.VALIDATION_ERROR,
        "A required field is missing.",
        400,
        { prismaCode: err.code },
      );
    default:
      return new AppError(
        ErrorCode.INTERNAL_ERROR,
        "A database error occurred.",
        500,
        { prismaCode: err.code },
      );
  }
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  const requestId: string = res.locals.requestId ?? "unknown";
  if (err instanceof ZodError) {
    logger.warn({ requestId, path: req.path, issues: err.issues }, "Request validation failed");

    const body: ErrorResponse = {
      error: ErrorCode.VALIDATION_ERROR,
      message: "Request validation failed. Please check the fields below.",
      requestId,
      details: err.issues.map((i) => ({
        field: i.path.join("."),
        message: i.message,
        code: i.code,
      })),
    };

    return res.status(400).json(body);
  }
  if (err instanceof multer.MulterError) {
    const multerError = err as Error & { code: string };
    logger.warn(
      {
        requestId,
        path: req.path,
        code: multerError.code,
      },
      "File upload validation failed"
    );

    let appError: AppError;

    switch (multerError.code) {
      case "LIMIT_FILE_SIZE":
        appError = AppError.badRequest(
          "Maximum file size is 10 MB."
        );
        break;

      case "LIMIT_FILE_COUNT":
        appError = AppError.badRequest(
          "Only one CSV file can be uploaded."
        );
        break;

      case "LIMIT_UNEXPECTED_FILE":
        appError = AppError.badRequest(
          "Unexpected upload field."
        );
        break;

      default:
        appError = AppError.badRequest(multerError.message);
        break;
    }

    return res.status(appError.statusCode).json({
      error: appError.code,
      message: appError.message,
      requestId,
      ...(appError.details ? { details: appError.details } : {}),
    } satisfies ErrorResponse);
  }
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
     if (err.code === "P2022") {
    console.dir(err, { depth: null });
  }
    const appErr = mapPrismaError(err);

    logger.warn(
      { requestId, path: req.path, prismaCode: err.code, message: appErr.message },
      "Prisma known error",
    );

    const body: ErrorResponse = {
      error: appErr.code,
      message: appErr.message,
      requestId,
      ...(appErr.details ? { details: appErr.details } : {}),
    };

    return res.status(appErr.statusCode).json(body);
  }
  if (
    err instanceof Prisma.PrismaClientValidationError ||
    err instanceof Prisma.PrismaClientInitializationError
  ) {
    logger.error({ requestId, path: req.path, err }, "Prisma client error");

    return res.status(500).json({
      error: ErrorCode.INTERNAL_ERROR,
      message: "A database error occurred.",
      requestId,
    } satisfies ErrorResponse);
  }
  if (err instanceof AppError) {
    // Operational errors (expected) → warn; programming errors → error
    if (err.isOperational) {
      logger.warn({ requestId, path: req.path, code: err.code, message: err.message }, "App error");
    } else {
      logger.error({ requestId, path: req.path, err }, "Non-operational AppError");
    }
    if (err.statusCode === 429) {
      const retryAfter = (err.details as { retryAfter?: number } | undefined)?.retryAfter;
      if (retryAfter) res.setHeader("Retry-After", String(retryAfter));
    }

    const body: ErrorResponse = {
      error: err.code,
      message: err.message,
      requestId,
      ...(err.details ? { details: err.details } : {}),
    };

    return res.status(err.statusCode).json(body);
  }

  logger.error({ requestId, path: req.path, err }, "Unhandled error");

  //console.error("ERROR:", err);
  return res.status(500).json({
    error: ErrorCode.INTERNAL_ERROR,
    message: "An unexpected error occurred. Please try again or contact support.",
    requestId,
  } satisfies ErrorResponse);
}
>>>>>>> ba2fe54 (add Integration domain schema foundation)
