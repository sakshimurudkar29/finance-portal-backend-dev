import { DatabasePropertyType } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";

export class WorkspaceImportService {
  /**
   * Read the first 5 rows of the provided JSON array.
   * Analyze the values of each key.
   * If all values are numeric, infer type NUMBER.
   * If valid date strings, infer DATE.
   * Otherwise, default to TEXT.
   * Return the inferred column schema mapping to the frontend.
   */
  async previewImport(data: any[]) {
    if (!Array.isArray(data) || data.length === 0) {
      return {};
    }

    const previewRows = data.slice(0, 5);
    const keys = Object.keys(previewRows[0] || {});
    const schema: Record<string, DatabasePropertyType> = {};

    for (const key of keys) {
      let isAllNumeric = true;
      let isAllDates = true;

      for (const row of previewRows) {
        const value = row[key];

        if (value === undefined || value === null || value === "") {
          continue;
        }

        if (typeof value === "number") {
          isAllDates = false; // numbers aren't valid date strings in this context usually
        } else if (typeof value === "string") {
          const num = Number(value);
          if (isNaN(num)) {
            isAllNumeric = false;
          }

          const parsedDate = Date.parse(value);
          if (isNaN(parsedDate)) {
            isAllDates = false;
          } else {
            // Check if it is purely numeric string, then it is not a valid date string for our purposes usually
            if (!isNaN(num)) {
                isAllDates = false;
            }
          }
        } else {
          isAllNumeric = false;
          isAllDates = false;
        }
      }

      // If every row was empty/null, they might both be true.
      // Default to TEXT if no meaningful check was successful.
      let hasValue = previewRows.some(row => row[key] !== undefined && row[key] !== null && row[key] !== "");
      if (!hasValue) {
        schema[key] = DatabasePropertyType.TEXT;
      } else if (isAllNumeric) {
        schema[key] = DatabasePropertyType.NUMBER;
      } else if (isAllDates) {
        schema[key] = DatabasePropertyType.DATE;
      } else {
        schema[key] = DatabasePropertyType.TEXT;
      }
    }

    return schema;
  }

  /**
   * Open a prisma.$transaction.
   * First, dynamically bulk create the DatabaseProperty records based on the user-confirmed schema.
   * Second, bulk insert DatabaseRow records storing the row values inside the JSONB data field.
   */
  async commitImport(
    databaseId: string,
    organizationId: string,
    schema: Record<string, DatabasePropertyType>,
    rows: any[]
  ) {
    return await prisma.$transaction(async (tx) => {
      const database = await tx.workspaceDatabase.findFirst({
        where: { id: databaseId, organizationId },
      });
      if (!database) {
        throw AppError.notFound("Database not found or belongs to another organization");
      }

      const propertiesToCreate = Object.entries(schema).map(([name, type]) => ({
        name,
        type,
        databaseId,
      }));

      if (propertiesToCreate.length > 0) {
        await tx.databaseProperty.createMany({
          data: propertiesToCreate,
        });
      }

      const rowsToCreate = rows.map((row) => ({
        databaseId,
        organizationId,
        data: row,
      }));

      if (rowsToCreate.length > 0) {
        await tx.databaseRow.createMany({
          data: rowsToCreate,
        });
      }

      return { success: true, rowsInserted: rowsToCreate.length };
    });
  }
}

export const workspaceImportService = new WorkspaceImportService();
