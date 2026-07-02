import fs from "fs/promises";
import path from "path";

import { AppError } from "../../shared/error";

const IMPORT_DIRECTORY = path.join(
  process.cwd(),
  "uploads",
  "import-errors"
);

/**
 * Ensure upload directory exists.
 */
export async function ensureImportDirectory(): Promise<void> {
  await fs.mkdir(IMPORT_DIRECTORY, {
    recursive: true,
  });
}

/**
 * Save file.
 *
 * Returns relative path stored in DB.
 */
export async function saveImportFile(
  fileName: string,
  content: string
): Promise<string> {
  await ensureImportDirectory();

  const absolutePath = path.join(
    IMPORT_DIRECTORY,
    fileName
  );

  await fs.writeFile(
    absolutePath,
    content,
    "utf8"
  );

  return path.join(
    "uploads",
    "import-errors",
    fileName
  );
}

/**
 * Convert DB relative path to absolute path.
 */
export async function resolveImportFile(
  relativePath: string
): Promise<string> {
  const absolutePath = path.join(
    process.cwd(),
    relativePath
  );

  try {
    await fs.access(absolutePath);

    return absolutePath;
  } catch {
    throw AppError.notFound(
      "Import file not found."
    );
  }
}

/**
 * Delete stored file.
 */
export async function deleteImportFile(
  relativePath: string
): Promise<void> {
  try {
    await fs.unlink(
      path.join(
        process.cwd(),
        relativePath
      )
    );
  } catch {
    // Ignore missing file.
  }
}

/**
 * Check file exists.
 */
export async function fileExists(
  relativePath: string
): Promise<boolean> {
  try {
    await fs.access(
      path.join(
        process.cwd(),
        relativePath
      )
    );

    return true;
  } catch {
    return false;
  }
}