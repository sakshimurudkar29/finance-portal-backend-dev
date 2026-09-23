import { DatabasePropertyType, WorkspaceBlockType } from "@prisma/client";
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

  parsePageContentToBlocks(content: string, format: string) {
    const maxContentSize = 5 * 1024 * 1024; // 5MB limit
    if (content.length > maxContentSize) {
      throw AppError.badRequest("File size exceeds 5MB limit");
    }

    const lines = content.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const blocks = [];
    
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      
      if (line.startsWith('# ')) {
        blocks.push({ type: WorkspaceBlockType.HEADING, content: { level: 1, text: line.substring(2).trim() } });
      } else if (line.startsWith('## ')) {
        blocks.push({ type: WorkspaceBlockType.HEADING, content: { level: 2, text: line.substring(3).trim() } });
      } else if (line.startsWith('### ')) {
        blocks.push({ type: WorkspaceBlockType.HEADING, content: { level: 3, text: line.substring(4).trim() } });
      } else if (line.startsWith('- ')) {
        blocks.push({ type: WorkspaceBlockType.BULLET_LIST, content: { text: line.substring(2).trim() } });
      } else if (line.startsWith('1. ') || line.match(/^\d+\.\s/)) {
        blocks.push({ type: WorkspaceBlockType.NUMBERED_LIST, content: { text: line.replace(/^\d+\.\s/, '').trim() } });
      } else if (line.startsWith('> ')) {
        blocks.push({ type: WorkspaceBlockType.QUOTE, content: { text: line.substring(2).trim() } });
      } else if (line.startsWith('---')) {
        blocks.push({ type: WorkspaceBlockType.DIVIDER, content: {} });
      } else if (line.startsWith('```')) {
        const language = line.substring(3).trim();
        let code = '';
        let j = i + 1;
        while (j < lines.length && !lines[j].startsWith('```')) {
          code += lines[j] + '\n';
          j++;
        }
        blocks.push({ type: WorkspaceBlockType.CODE, content: { language: language || 'plaintext', text: code.trim() } });
        i = j;
      } else if (format === 'html' && line.match(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi)) {
        blocks.push({ type: WorkspaceBlockType.TEXT, content: { text: line.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '').trim() } });
      } else {
        blocks.push({ type: WorkspaceBlockType.TEXT, content: { text: line } });
      }
    }

    return blocks;
  }

  async previewPageImport(content: string, format: string) {
    const blocks = this.parsePageContentToBlocks(content, format);
    return {
      preview: true,
      blockCount: blocks.length,
      blocks: blocks.slice(0, 10),
    };
  }

  async commitPageImport(pageId: string, organizationId: string, content: string, format: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId }
    });
    if (!page) {
      throw AppError.notFound("Page not found");
    }

    const blocks = this.parsePageContentToBlocks(content, format);
    
    const lastBlock = await prisma.workspaceBlock.findFirst({
      where: { pageId },
      orderBy: { position: 'desc' },
    });
    
    let currentPosition = lastBlock ? lastBlock.position + 1 : 1;
    
    const blocksToCreate = blocks.map(b => {
      const block = {
        pageId,
        organizationId,
        type: b.type,
        content: b.content,
        position: currentPosition,
      };
      currentPosition += 1;
      return block;
    });

    if (blocksToCreate.length > 0) {
      await prisma.workspaceBlock.createMany({ data: blocksToCreate });
    }

    return { success: true, blocksCreated: blocksToCreate.length };
  }
}

export const workspaceImportService = new WorkspaceImportService();
