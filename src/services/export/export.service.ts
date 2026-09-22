import PDFDocument from "pdfkit";
import * as XLSX from "xlsx";
import { AttachmentTargetType, ProjectMemberRole } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { generateCSV, sanitizeCsvFormula } from "../../utils/csv";
import { AttachmentAuthorizationService } from "../attachment/attachmentAuthorization.service";
import { ExportFormat, ExportRequestInput } from "../../validators/attachment.validator";
import { AuditEventService } from "../auditEvent.service";

export function escapeHtml(str: string | null | undefined): string {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;")
    .replace(/(javascript|vbscript|data):/gi, "$1_blocked:");
}

export interface ResolvedExportData {
  entityType: AttachmentTargetType;
  entityId: string;
  title: string;
  overview: Record<string, any>;
  details: Record<string, any[]>;
}

export interface ExportResult {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export class ExportService {
  /**
   * Resolve and structure data for the specified target entity.
   */
  public static async resolveExportData(
    organizationId: string,
    entityType: AttachmentTargetType,
    entityId: string,
    options?: ExportRequestInput["options"],
    userId?: string,
    userRole?: string
  ): Promise<ResolvedExportData> {
    // 1. Authorize access
    await AttachmentAuthorizationService.validateTargetEntityAccess(
      organizationId,
      entityType,
      entityId,
      userId,
      userRole,
      ProjectMemberRole.VIEWER
    );

    const includeAttachments = options?.includeAttachments !== false;
    const includeChildren = options?.includeChildren !== false;
    const includeActivities = options?.includeActivities === true;
    const includeComments = options?.includeComments === true;

    // 2. Fetch attachments if requested
    let attachments: any[] = [];
    if (includeAttachments) {
      attachments = await prisma.attachment.findMany({
        where: {
          organizationId,
          entityType,
          entityId,
          isArchived: false,
        },
        include: {
          fileUpload: true,
          createdBy: { select: { id: true, name: true, email: true } },
        },
        orderBy: { createdAt: "desc" },
      });
    }

    const formattedAttachments = attachments.map((a) => ({
      attachmentId: a.id,
      filename: a.fileUpload.fileName,
      fileSize: a.fileUpload.fileSize,
      mimeType: a.fileUpload.fileType,
      uploadedBy: a.createdBy?.name ?? a.createdBy?.email ?? "Unknown",
      createdAt: a.createdAt.toISOString(),
    }));

    // 3. Resolve by entityType
    switch (entityType) {
      case AttachmentTargetType.PROJECT: {
        const project = await prisma.project.findFirst({
          where: { id: entityId, organizationId },
          include: {
            client: { select: { id: true, name: true } },
            members: {
              include: {
                user: { select: { id: true, name: true, email: true } },
              },
            },
            tasks: includeChildren
              ? {
                  select: {
                    id: true,
                    title: true,
                    status: true,
                    priority: true,
                    dueDate: true,
                    assignedTo: { select: { name: true, email: true } },
                  },
                }
              : undefined,
            pages: includeChildren
              ? {
                  select: {
                    id: true,
                    title: true,
                    createdAt: true,
                    isArchived: true,
                  },
                }
              : undefined,
          },
        });

        if (!project) {
          throw AppError.notFound("Project not found");
        }

        const projectData = project as any;

        const overview = {
          ID: project.id,
          Name: project.name,
          Description: project.description ?? "",
          Status: project.status,
          Client: project.client?.name ?? "None",
          StartDate: project.startDate ? new Date(project.startDate).toISOString() : "",
          EndDate: project.endDate ? new Date(project.endDate).toISOString() : "",
          CreatedAt: project.createdAt ? new Date(project.createdAt).toISOString() : "",
          MemberCount: project.members.length,
          TaskCount: projectData.tasks ? projectData.tasks.length : 0,
          PageCount: projectData.pages ? projectData.pages.length : 0,
          AttachmentCount: formattedAttachments.length,
        };

        const details: Record<string, any[]> = {
          Members: project.members.map((m) => ({
            userId: m.userId,
            name: m.user.name,
            email: m.user.email,
            role: m.role,
          })),
        };

        if (includeChildren && projectData.tasks) {
          details.Tasks = projectData.tasks.map((t: any) => ({
            id: t.id,
            title: t.title,
            status: t.status,
            priority: t.priority,
            dueDate: t.dueDate ? t.dueDate.toISOString() : "",
            assignedTo: t.assignedTo?.name ?? t.assignedTo?.email ?? "Unassigned",
          }));
        }

        if (includeChildren && projectData.pages) {
          details.Pages = projectData.pages.map((p: any) => ({
            id: p.id,
            title: p.title,
            isArchived: p.isArchived,
            createdAt: p.createdAt.toISOString(),
          }));
        }

        if (includeAttachments) {
          details.Attachments = formattedAttachments;
        }

        return {
          entityType,
          entityId,
          title: project.name,
          overview,
          details,
        };
      }

      case AttachmentTargetType.TASK: {
        const task = await prisma.task.findFirst({
          where: { id: entityId, organizationId },
          include: {
            project: { select: { id: true, name: true } },
            assignedTo: { select: { id: true, name: true, email: true } },
            subtasks: includeChildren
              ? {
                  select: {
                    id: true,
                    title: true,
                    status: true,
                    priority: true,
                    dueDate: true,
                  },
                }
              : undefined,
            activities: includeActivities
              ? {
                  select: {
                    id: true,
                    type: true,
                    oldValue: true,
                    newValue: true,
                    metadata: true,
                    createdAt: true,
                    actor: { select: { name: true, email: true } },
                  },
                  orderBy: { createdAt: "desc" as const },
                  take: 20,
                }
              : undefined,
            comments: includeComments
              ? {
                  select: {
                    id: true,
                    content: true,
                    createdAt: true,
                    author: { select: { name: true, email: true } },
                  },
                  orderBy: { createdAt: "desc" as const },
                  take: 20,
                }
              : undefined,
          },
        });

        if (!task) {
          throw AppError.notFound("Task not found");
        }

        const taskData = task as any;

        const overview = {
          ID: task.id,
          Title: task.title,
          Description: task.description ?? "",
          Status: task.status,
          Priority: task.priority,
          Project: taskData.project?.name ?? "None",
          AssignedTo: taskData.assignedTo?.name ?? taskData.assignedTo?.email ?? "Unassigned",
          DueDate: task.dueDate ? new Date(task.dueDate).toISOString() : "",
          CreatedAt: task.createdAt ? new Date(task.createdAt).toISOString() : "",
          UpdatedAt: task.updatedAt ? new Date(task.updatedAt).toISOString() : "",
          AttachmentCount: formattedAttachments.length,
        };

        const details: Record<string, any[]> = {};

        if (includeChildren && taskData.subtasks) {
          details.Subtasks = taskData.subtasks.map((s: any) => ({
            id: s.id,
            title: s.title,
            status: s.status,
            priority: s.priority,
            dueDate: s.dueDate ? s.dueDate.toISOString() : "",
          }));
        }

        if (includeAttachments) {
          details.Attachments = formattedAttachments;
        }

        if (includeActivities && taskData.activities) {
          details.Activities = taskData.activities.map((a: any) => ({
            id: a.id,
            type: a.type,
            details: a.metadata ? (typeof a.metadata === "object" ? JSON.stringify(a.metadata) : String(a.metadata)) : `${a.oldValue ?? ""} -> ${a.newValue ?? ""}`,
            performedBy: a.actor?.name ?? a.actor?.email ?? "System",
            createdAt: a.createdAt.toISOString(),
          }));
        }

        if (includeComments && taskData.comments) {
          details.Comments = taskData.comments.map((c: any) => ({
            id: c.id,
            content: c.content,
            author: c.author?.name ?? c.author?.email ?? "Unknown",
            createdAt: c.createdAt.toISOString(),
          }));
        }

        return {
          entityType,
          entityId,
          title: task.title,
          overview,
          details,
        };
      }

      case AttachmentTargetType.PAGE: {
        const page = await prisma.workspacePage.findFirst({
          where: { id: entityId, organizationId },
          include: {
            project: { select: { id: true, name: true } },
            createdBy: { select: { id: true, name: true, email: true } },
            blocks: {
              orderBy: { position: "asc" },
              select: {
                id: true,
                type: true,
                content: true,
                position: true,
              },
            },
            children: includeChildren
              ? {
                  select: {
                    id: true,
                    title: true,
                    createdAt: true,
                  },
                }
              : undefined,
          },
        });

        if (!page) {
          throw AppError.notFound("Page not found");
        }

        const pageData = page as any;

        const overview = {
          ID: page.id,
          Title: page.title,
          Icon: page.icon ?? "",
          Project: page.project?.name ?? "None",
          CreatedBy: page.createdBy?.name ?? page.createdBy?.email ?? "System",
          BlockCount: page.blocks.length,
          CreatedAt: page.createdAt ? new Date(page.createdAt).toISOString() : "",
          UpdatedAt: page.updatedAt ? new Date(page.updatedAt).toISOString() : "",
          AttachmentCount: formattedAttachments.length,
        };

        const details: Record<string, any[]> = {
          Blocks: page.blocks.map((b) => ({
            id: b.id,
            type: b.type,
            content: typeof b.content === "object" ? JSON.stringify(b.content) : String(b.content ?? ""),
            position: b.position,
          })),
        };

        if (includeChildren && pageData.children) {
          details.Subpages = pageData.children.map((sp: any) => ({
            id: sp.id,
            title: sp.title,
            createdAt: sp.createdAt.toISOString(),
          }));
        }

        if (includeAttachments) {
          details.Attachments = formattedAttachments;
        }

        return {
          entityType,
          entityId,
          title: page.title,
          overview,
          details,
        };
      }
    }
  }

  /**
   * Export to CSV.
   */
  public static exportToCsv(data: ResolvedExportData): ExportResult {
    const safeTitle = data.title.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `${data.entityType.toLowerCase()}_${safeTitle}_${Date.now()}.csv`;

    // Flatten overview into a tabular array or combine with details
    const flatRows: any[] = [];

    // First section: Overview record
    flatRows.push({
      Section: "OVERVIEW",
      Field: "Entity",
      Value: data.entityType,
      Extra1: "",
      Extra2: "",
    });

    for (const [k, v] of Object.entries(data.overview)) {
      flatRows.push({
        Section: "OVERVIEW",
        Field: k,
        Value: String(v ?? ""),
        Extra1: "",
        Extra2: "",
      });
    }

    // Detail sections
    for (const [sectionName, items] of Object.entries(data.details)) {
      items.forEach((item, idx) => {
        flatRows.push({
          Section: sectionName,
          Field: item.title || item.name || item.filename || item.action || `Item ${idx + 1}`,
          Value: item.status || item.role || item.mimeType || item.content || item.details || "",
          Extra1: item.dueDate || item.assignedTo || item.email || item.fileSize || item.uploadedBy || "",
          Extra2: item.id || item.userId || item.attachmentId || "",
        });
      });
    }

    const csvContent = generateCSV(flatRows, ["Section", "Field", "Value", "Extra1", "Extra2"]);

    return {
      filename,
      mimeType: "text/csv",
      buffer: Buffer.from(csvContent, "utf-8"),
    };
  }

  /**
   * Export to XLSX (Excel).
   */
  public static exportToXlsx(data: ResolvedExportData): ExportResult {
    const safeTitle = data.title.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `${data.entityType.toLowerCase()}_${safeTitle}_${Date.now()}.xlsx`;

    const wb = XLSX.utils.book_new();

    // Sheet 1: Overview
    const overviewRows = Object.entries(data.overview).map(([Field, Value]) => ({
      Field: sanitizeCsvFormula(Field),
      Value: sanitizeCsvFormula(String(Value ?? "")),
    }));
    const overviewSheet = XLSX.utils.json_to_sheet(overviewRows);
    XLSX.utils.book_append_sheet(wb, overviewSheet, "Overview");

    // Additional sheets for each details category
    for (const [sectionName, items] of Object.entries(data.details)) {
      if (items.length > 0) {
        const sanitizedItems = items.map((item) => {
          const sanitized: Record<string, any> = {};
          for (const [k, v] of Object.entries(item)) {
            sanitized[k] = sanitizeCsvFormula(v);
          }
          return sanitized;
        });
        const sheet = XLSX.utils.json_to_sheet(sanitizedItems);
        const sheetName = sectionName.slice(0, 31); // Excel 31 character sheet name limit
        XLSX.utils.book_append_sheet(wb, sheet, sheetName);
      }
    }

    const buffer = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    return {
      filename,
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer),
    };
  }

  /**
   * Export to Markdown.
   */
  public static exportToMarkdown(data: ResolvedExportData): ExportResult {
    const safeTitle = data.title.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `${data.entityType.toLowerCase()}_${safeTitle}_${Date.now()}.md`;

    let md = `# ${data.entityType}: ${data.title}\n\n`;
    md += `*Exported on ${new Date().toUTCString()}*\n\n`;

    md += `## Overview\n\n`;
    md += `| Property | Value |\n`;
    md += `| --- | --- |\n`;
    for (const [k, v] of Object.entries(data.overview)) {
      md += `| **${k}** | ${String(v ?? "").replace(/\|/g, "\\|")} |\n`;
    }
    md += `\n`;

    for (const [sectionName, items] of Object.entries(data.details)) {
      md += `## ${sectionName}\n\n`;
      if (items.length === 0) {
        md += `*No items found.*\n\n`;
        continue;
      }

      const headers = Object.keys(items[0]);
      md += `| ${headers.join(" | ")} |\n`;
      md += `| ${headers.map(() => "---").join(" | ")} |\n`;

      for (const item of items) {
        const row = headers.map((h) => String(item[h] ?? "").replace(/\|/g, "\\|"));
        md += `| ${row.join(" | ")} |\n`;
      }
      md += `\n`;
    }

    return {
      filename,
      mimeType: "text/markdown",
      buffer: Buffer.from(md, "utf-8"),
    };
  }

  /**
   * Export to HTML (XSS-safe).
   */
  public static exportToHtml(data: ResolvedExportData): ExportResult {
    const safeTitle = data.title.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `${data.entityType.toLowerCase()}_${safeTitle}_${Date.now()}.html`;

    let html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(data.entityType)} - ${escapeHtml(data.title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; margin: 30px; color: #1f2937; background: #f9fafb; }
    .container { max-width: 900px; margin: 0 auto; background: #ffffff; padding: 30px; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
    h1 { color: #111827; border-bottom: 2px solid #e5e7eb; padding-bottom: 12px; margin-top: 0; }
    h2 { color: #374151; margin-top: 28px; margin-bottom: 12px; }
    .meta { font-size: 13px; color: #6b7280; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 14px; }
    th, td { border: 1px solid #e5e7eb; padding: 10px 12px; text-align: left; }
    th { background-color: #f3f4f6; font-weight: 600; color: #374151; }
    tr:nth-child(even) { background-color: #f9fafb; }
    .empty { color: #9ca3af; font-style: italic; }
  </style>
</head>
<body>
  <div class="container">
    <h1>${escapeHtml(data.entityType)}: ${escapeHtml(data.title)}</h1>
    <div class="meta">Exported on ${escapeHtml(new Date().toUTCString())}</div>

    <h2>Overview</h2>
    <table>
      <thead>
        <tr><th>Property</th><th>Value</th></tr>
      </thead>
      <tbody>`;

    for (const [k, v] of Object.entries(data.overview)) {
      html += `\n        <tr><td><strong>${escapeHtml(k)}</strong></td><td>${escapeHtml(String(v ?? ""))}</td></tr>`;
    }

    html += `\n      </tbody>
    </table>`;

    for (const [sectionName, items] of Object.entries(data.details)) {
      html += `\n    <h2>${escapeHtml(sectionName)}</h2>`;
      if (items.length === 0) {
        html += `\n    <p class="empty">No items recorded.</p>`;
        continue;
      }

      const headers = Object.keys(items[0]);
      html += `\n    <table>
      <thead>
        <tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr>
      </thead>
      <tbody>`;

      for (const item of items) {
        html += `\n        <tr>${headers.map((h) => `<td>${escapeHtml(String(item[h] ?? ""))}</td>`).join("")}</tr>`;
      }

      html += `\n      </tbody>
    </table>`;
    }

    html += `\n  </div>
</body>
</html>`;

    return {
      filename,
      mimeType: "text/html",
      buffer: Buffer.from(html, "utf-8"),
    };
  }

  /**
   * Export to PDF via PDFKit.
   */
  public static async exportToPdf(data: ResolvedExportData): Promise<ExportResult> {
    const safeTitle = data.title.replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `${data.entityType.toLowerCase()}_${safeTitle}_${Date.now()}.pdf`;

    return new Promise((resolve, reject) => {
      try {
        const doc = new PDFDocument({ margin: 40, size: "A4" });
        const chunks: Buffer[] = [];

        doc.on("data", (chunk) => chunks.push(chunk));
        doc.on("end", () => {
          resolve({
            filename,
            mimeType: "application/pdf",
            buffer: Buffer.concat(chunks),
          });
        });
        doc.on("error", reject);

        // Header
        doc.fontSize(20).text(`${data.entityType}: ${data.title}`);
        doc.fontSize(9).fillColor("#666666").text(`Exported on ${new Date().toUTCString()}`);
        doc.moveDown();

        // Overview Section
        doc.fontSize(14).fillColor("#000000").text("Overview");
        doc.moveDown(0.5);

        doc.fontSize(10);
        for (const [k, v] of Object.entries(data.overview)) {
          doc.text(`${k}: ${v ?? "-"}`);
        }
        doc.moveDown();

        // Detail Sections
        for (const [sectionName, items] of Object.entries(data.details)) {
          doc.fontSize(14).fillColor("#000000").text(sectionName);
          doc.moveDown(0.5);

          if (items.length === 0) {
            doc.fontSize(10).fillColor("#777777").text("No items.");
            doc.moveDown();
            continue;
          }

          doc.fontSize(9).fillColor("#222222");
          items.forEach((item, idx) => {
            const summary = Object.entries(item)
              .map(([k, v]) => `${k}: ${v}`)
              .join(" | ");
            doc.text(`${idx + 1}. ${summary}`);
          });

          doc.moveDown();
        }

        doc.end();
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Unified export dispatcher.
   */
  public static async exportEntity(
    organizationId: string,
    input: ExportRequestInput,
    userId: string,
    userRole?: string
  ): Promise<ExportResult> {
    const data = await this.resolveExportData(
      organizationId,
      input.entityType,
      input.entityId,
      input.options,
      userId,
      userRole
    );

    let result: ExportResult;
    switch (input.format) {
      case "csv":
        result = await this.exportToCsv(data);
        break;
      case "xlsx":
        result = await this.exportToXlsx(data);
        break;
      case "markdown":
        result = await this.exportToMarkdown(data);
        break;
      case "html":
        result = await this.exportToHtml(data);
        break;
      case "pdf":
        result = await this.exportToPdf(data);
        break;
      default:
        throw AppError.badRequest(`Unsupported export format: ${input.format}`);
    }

    // Record audit event for export generation
    await AuditEventService.record({
      organizationId,
      userId,
      action: "EXPORT_GENERATED",
      entity: input.entityType,
      entityId: input.entityId,
      details: {
        format: input.format,
        filename: result.filename,
        fileSize: result.buffer.length,
      },
    });

    return result;
  }
}
