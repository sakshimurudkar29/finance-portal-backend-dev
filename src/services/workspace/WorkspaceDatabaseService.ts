import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import type { DatabasePropertyType, DatabaseViewType } from "@prisma/client";

export class WorkspaceDatabaseService {
  async createDatabase(pageId: string, name: string, organizationId: string) {
    const page = await prisma.workspacePage.findFirst({
      where: { id: pageId, organizationId },
    });
    if (!page) {
      throw AppError.notFound("Page not found");
    }

    const existingDb = await prisma.workspaceDatabase.findFirst({
      where: { pageId, organizationId },
    });
    if (existingDb) {
      throw AppError.badRequest("Page already has a database");
    }

    return prisma.workspaceDatabase.create({
      data: {
        name,
        pageId,
        organizationId,
      },
    });
  }

  async getDatabase(databaseId: string, organizationId: string) {
    const db = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId },
      include: {
        properties: true,
        views: true,
        rows: true,
      },
    });
    if (!db) {
      throw AppError.notFound("Database not found");
    }
    return db;
  }

  async getDatabaseByPageId(pageId: string, organizationId: string) {
    const db = await prisma.workspaceDatabase.findFirst({
      where: { pageId, organizationId },
      include: {
        properties: true,
        views: true,
        rows: true,
      },
    });
    if (!db) {
      throw AppError.notFound("Database not found for this page");
    }
    return db;
  }

  async deleteDatabase(databaseId: string, organizationId: string) {
    const db = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId },
    });
    if (!db) {
      throw AppError.notFound("Database not found");
    }

    return prisma.workspaceDatabase.delete({
      where: { id: databaseId },
    });
  }

  async addProperty(
    databaseId: string,
    name: string,
    type: DatabasePropertyType,
    options: any,
    organizationId: string
  ) {
    const db = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId },
    });
    if (!db) {
      throw AppError.notFound("Database not found");
    }

    return prisma.databaseProperty.create({
      data: {
        name,
        type,
        options: options || {},
        databaseId,
      },
    });
  }

  async updateProperty(
    propertyId: string,
    name: string,
    type: DatabasePropertyType,
    options: any,
    organizationId: string
  ) {
    const property = await prisma.databaseProperty.findFirst({
      where: { id: propertyId, database: { organizationId } },
    });
    if (!property) {
      throw AppError.notFound("Property not found");
    }

    return prisma.databaseProperty.update({
      where: { id: propertyId },
      data: {
        name,
        type,
        options: options || {},
      },
    });
  }

  async deleteProperty(propertyId: string, organizationId: string) {
    const property = await prisma.databaseProperty.findFirst({
      where: { id: propertyId, database: { organizationId } },
    });
    if (!property) {
      throw AppError.notFound("Property not found");
    }

    return prisma.databaseProperty.delete({
      where: { id: propertyId },
    });
  }

  async createRow(databaseId: string, data: any, organizationId: string) {
    const db = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId },
    });
    if (!db) {
      throw AppError.notFound("Database not found");
    }

    return prisma.databaseRow.create({
      data: {
        data: data || {},
        databaseId,
        organizationId,
      },
    });
  }

  async updateRow(rowId: string, data: any, organizationId: string) {
    const row = await prisma.databaseRow.findFirst({
      where: { id: rowId, organizationId },
    });
    if (!row) {
      throw AppError.notFound("Row not found");
    }

    return prisma.databaseRow.update({
      where: { id: rowId },
      data: { data },
    });
  }

  async deleteRow(rowId: string, organizationId: string) {
    const row = await prisma.databaseRow.findFirst({
      where: { id: rowId, organizationId },
    });
    if (!row) {
      throw AppError.notFound("Row not found");
    }

    return prisma.databaseRow.delete({
      where: { id: rowId },
    });
  }

  async bulkUpsertRows(
    databaseId: string,
    rows: { id?: string; data: any }[],
    organizationId: string
  ) {
    const db = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId },
    });
    if (!db) {
      throw AppError.notFound("Database not found");
    }

    const rowIdsToUpdate = rows.filter((r) => r.id).map((r) => r.id as string);
    if (rowIdsToUpdate.length > 0) {
      const existingRows = await prisma.databaseRow.findMany({
        where: {
          id: { in: rowIdsToUpdate },
          databaseId,
          organizationId,
        },
        select: { id: true },
      });
      const validRowIds = new Set(existingRows.map((r) => r.id));
      for (const id of rowIdsToUpdate) {
        if (!validRowIds.has(id)) {
          throw AppError.notFound(`Row ${id} not found in this database`);
        }
      }
    }

    return prisma.$transaction(
      rows.map((row) => {
        if (row.id) {
          return prisma.databaseRow.update({
            where: { id: row.id },
            data: { data: row.data },
          });
        }
        return prisma.databaseRow.create({
          data: {
            data: row.data,
            databaseId,
            organizationId,
          },
        });
      })
    );
  }

  async createView(
    databaseId: string,
    name: string,
    type: DatabaseViewType,
    config: any,
    organizationId: string
  ) {
    const db = await prisma.workspaceDatabase.findFirst({
      where: { id: databaseId, organizationId },
    });
    if (!db) {
      throw AppError.notFound("Database not found");
    }

    return prisma.databaseView.create({
      data: {
        name,
        type,
        config: config || {},
        databaseId,
      },
    });
  }

  async updateView(
    viewId: string,
    name: string,
    type: DatabaseViewType,
    config: any,
    organizationId: string
  ) {
    const view = await prisma.databaseView.findFirst({
      where: { id: viewId, database: { organizationId } },
    });
    if (!view) {
      throw AppError.notFound("View not found");
    }

    return prisma.databaseView.update({
      where: { id: viewId },
      data: {
        name,
        type,
        config: config || {},
      },
    });
  }

  async deleteView(viewId: string, organizationId: string) {
    const view = await prisma.databaseView.findFirst({
      where: { id: viewId, database: { organizationId } },
    });
    if (!view) {
      throw AppError.notFound("View not found");
    }

    return prisma.databaseView.delete({
      where: { id: viewId },
    });
  }
}

export const workspaceDatabaseService = new WorkspaceDatabaseService();
