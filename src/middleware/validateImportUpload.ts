import { NextFunction, Request, Response } from "express";

import { AppError } from "../shared/error";

export function validateImportUpload(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!req.file) {
    return next(
      AppError.badRequest(
        "Spreadsheet file (CSV, XLSX, or XLS) is required."
      )
    );
  }

  next();
}