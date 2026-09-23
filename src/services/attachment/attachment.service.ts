import { AttachmentTargetType, ProjectMemberRole } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { getS3SignedDownloadUrl } from "../../lib/s3";
import {
  CreateAttachmentInput,
  ListAttachmentsQuery,
  UpdateAttachmentInput,
} from "../../validators/attachment.validator";
import { AttachmentAuthorizationService } from "./attachmentAuthorization.service";

export interface PreviewMetadataResult {
  attachmentId: string;
  fileUploadId: string;
  filename: string;
  mimeType: string;
  size: number;
  previewType: "image" | "pdf" | "csv" | "text" | "other";
  previewSupported: boolean;
  previewUrl: string;
  metadata: any;
  entityType: AttachmentTargetType;
  entityId: string;
  createdAt: Date;
  updatedAt: Date;
}

export class AttachmentService {
  /**
   * Attach an existing FileUpload to a target entity (PROJECT, TASK, PAGE).
   * Enforces multi-tenancy, RBAC, FK consistency, and status validation.
   */
  public static async attachFile(
    organizationId: string,
    input: CreateAttachmentInput,
    userId: string,
    userRole?: string
  ) {
    // 1. Strict entityId vs FK consistency checks
    if (input.entityType === AttachmentTargetType.PROJECT) {
      if (input.projectId && input.projectId !== input.entityId) {
        throw AppError.badRequest(
          `Conflicting projectId provided for PROJECT entity: expected ${input.entityId}, got ${input.projectId}`
        );
      }
      if (input.taskId) {
        throw AppError.badRequest("taskId must not be provided when entityType is PROJECT");
      }
      if (input.pageId) {
        throw AppError.badRequest("pageId must not be provided when entityType is PROJECT");
      }
    } else if (input.entityType === AttachmentTargetType.TASK) {
      if (input.taskId && input.taskId !== input.entityId) {
        throw AppError.badRequest(
          `Conflicting taskId provided for TASK entity: expected ${input.entityId}, got ${input.taskId}`
        );
      }
      if (input.projectId) {
        throw AppError.badRequest("projectId must not be provided when entityType is TASK");
      }
      if (input.pageId) {
        throw AppError.badRequest("pageId must not be provided when entityType is TASK");
      }
    } else if (input.entityType === AttachmentTargetType.PAGE) {
      if (input.pageId && input.pageId !== input.entityId) {
        throw AppError.badRequest(
          `Conflicting pageId provided for PAGE entity: expected ${input.entityId}, got ${input.pageId}`
        );
      }
      if (input.projectId) {
        throw AppError.badRequest("projectId must not be provided when entityType is PAGE");
      }
      if (input.taskId) {
        throw AppError.badRequest("taskId must not be provided when entityType is PAGE");
      }
    }

    // 2. Validate target entity exists and user has permission to modify it
    await AttachmentAuthorizationService.validateTargetEntityAccess(
      organizationId,
      input.entityType,
      input.entityId,
      userId,
      userRole,
      ProjectMemberRole.MEMBER
    );

    // 3. Verify FileUpload exists, belongs to same organization, and status is valid
    const fileUpload = await prisma.fileUpload.findFirst({
      where: {
        id: input.fileUploadId,
        organizationId,
      },
    });

    if (!fileUpload) {
      throw AppError.notFound("FileUpload not found or belongs to another organization");
    }

    if (fileUpload.status === "FAILED") {
      throw AppError.badRequest("Cannot attach a file with FAILED status");
    }

    // 4. Check for duplicate attachment
    const existingAttachment = await prisma.attachment.findUnique({
      where: {
        fileUploadId_entityType_entityId: {
          fileUploadId: input.fileUploadId,
          entityType: input.entityType,
          entityId: input.entityId,
        },
      },
      include: {
        fileUpload: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    if (existingAttachment) {
      if (existingAttachment.isArchived) {
        // Reactivate archived attachment
        return prisma.attachment.update({
          where: { id: existingAttachment.id },
          data: {
            isArchived: false,
            archivedAt: null,
            metadata: (input.metadata ?? existingAttachment.metadata ?? {}) as any,
          },
          include: {
            fileUpload: true,
            createdBy: {
              select: { id: true, name: true, email: true },
            },
          },
        });
      }
      throw AppError.conflict("File is already attached to this target entity");
    }

    // 5. Create new Attachment record with consistent foreign keys
    const attachment = await prisma.attachment.create({
      data: {
        organizationId,
        fileUploadId: input.fileUploadId,
        entityType: input.entityType,
        entityId: input.entityId,
        createdById: userId,
        metadata: (input.metadata ?? {}) as any,
        projectId: input.entityType === AttachmentTargetType.PROJECT ? input.entityId : null,
        taskId: input.entityType === AttachmentTargetType.TASK ? input.entityId : null,
        pageId: input.entityType === AttachmentTargetType.PAGE ? input.entityId : null,
      },
      include: {
        fileUpload: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    return attachment;
  }

  /**
   * List attachments scoped to an organization and optionally target entity or file.
   */
  public static async listAttachments(
    organizationId: string,
    query: ListAttachmentsQuery,
    userId?: string,
    userRole?: string
  ) {
    // If querying for a specific target entity, authorize access to it first
    if (query.entityType && query.entityId) {
      await AttachmentAuthorizationService.validateTargetEntityAccess(
        organizationId,
        query.entityType,
        query.entityId,
        userId,
        userRole,
        ProjectMemberRole.VIEWER
      );
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: any = {
      organizationId,
    };

    if (query.entityType) {
      where.entityType = query.entityType;
    }
    if (query.entityId) {
      where.entityId = query.entityId;
    }
    if (query.fileUploadId) {
      where.fileUploadId = query.fileUploadId;
    }
    if (query.isArchived !== undefined) {
      where.isArchived = query.isArchived;
    }

    const [attachments, total] = await Promise.all([
      prisma.attachment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: {
          fileUpload: true,
          createdBy: {
            select: { id: true, name: true, email: true },
          },
        },
      }),
      prisma.attachment.count({ where }),
    ]);

    return {
      attachments,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    };
  }

  /**
   * Get attachment details by ID with authorization.
   */
  public static async getAttachmentById(
    organizationId: string,
    attachmentId: string,
    userId?: string,
    userRole?: string
  ) {
    const attachment = await AttachmentAuthorizationService.validateAttachmentAccess(
      organizationId,
      attachmentId,
      userId,
      userRole,
      ProjectMemberRole.VIEWER
    );

    const fullAttachment = await prisma.attachment.findUnique({
      where: { id: attachment.id },
      include: {
        fileUpload: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    return fullAttachment;
  }

  /**
   * Update attachment metadata.
   */
  public static async updateAttachment(
    organizationId: string,
    attachmentId: string,
    input: UpdateAttachmentInput,
    userId: string,
    userRole?: string
  ) {
    const attachment = await AttachmentAuthorizationService.validateAttachmentAccess(
      organizationId,
      attachmentId,
      userId,
      userRole,
      ProjectMemberRole.MEMBER
    );

    return prisma.attachment.update({
      where: { id: attachment.id },
      data: {
        metadata: (input.metadata !== undefined ? input.metadata : attachment.metadata) as any,
      },
      include: {
        fileUpload: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }

  /**
   * Detach an attachment.
   * STRICT SAFETY GUARANTEE:
   * Deletes ONLY the Attachment record.
   * FileUpload and S3 assets are NEVER deleted or modified.
   */
  public static async detachAttachment(
    organizationId: string,
    attachmentId: string,
    userId: string,
    userRole?: string
  ) {
    const attachment = await AttachmentAuthorizationService.validateAttachmentAccess(
      organizationId,
      attachmentId,
      userId,
      userRole,
      ProjectMemberRole.MEMBER
    );

    await prisma.attachment.delete({
      where: { id: attachment.id },
    });

    return {
      message: "Attachment detached successfully",
      attachmentId: attachment.id,
      fileUploadId: attachment.fileUploadId,
      fileUploadPreserved: true,
    };
  }

  /**
   * Archive or unarchive an attachment.
   * STRICT SAFETY GUARANTEE:
   * Only toggles `isArchived` and `archivedAt` on the Attachment record.
   * FileUpload and S3 assets are NEVER modified or deleted.
   */
  public static async setArchiveStatus(
    organizationId: string,
    attachmentId: string,
    isArchived: boolean,
    userId: string,
    userRole?: string
  ) {
    const attachment = await AttachmentAuthorizationService.validateAttachmentAccess(
      organizationId,
      attachmentId,
      userId,
      userRole,
      ProjectMemberRole.MEMBER
    );

    const updated = await prisma.attachment.update({
      where: { id: attachment.id },
      data: {
        isArchived,
        archivedAt: isArchived ? new Date() : null,
      },
      include: {
        fileUpload: true,
        createdBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });

    return updated;
  }

  /**
   * Generate a pre-signed S3 download URL after verifying authorization.
   * Never returns a permanent URL.
   */
  public static async getDownloadUrl(
    organizationId: string,
    attachmentId: string,
    userId?: string,
    userRole?: string,
    expiresInSeconds = 15 * 60
  ) {
    const attachment = await AttachmentAuthorizationService.validateAttachmentAccess(
      organizationId,
      attachmentId,
      userId,
      userRole,
      ProjectMemberRole.VIEWER
    );

    if (attachment.isArchived) {
      throw AppError.badRequest("Cannot download or preview an archived attachment. Unarchive the attachment first.");
    }

    const downloadUrl = await getS3SignedDownloadUrl(
      attachment.fileUpload.s3Key,
      expiresInSeconds
    );

    return {
      downloadUrl,
      expiresIn: expiresInSeconds,
      filename: attachment.fileUpload.fileName,
      mimeType: attachment.fileUpload.fileType,
      size: attachment.fileUpload.fileSize,
    };
  }

  /**
   * Determine the preview type and generate safe preview metadata + signed URL.
   */
  public static async getPreviewMetadata(
    organizationId: string,
    attachmentId: string,
    userId?: string,
    userRole?: string
  ): Promise<PreviewMetadataResult> {
    const attachment = await AttachmentAuthorizationService.validateAttachmentAccess(
      organizationId,
      attachmentId,
      userId,
      userRole,
      ProjectMemberRole.VIEWER
    );

    if (attachment.isArchived) {
      throw AppError.badRequest("Cannot download or preview an archived attachment. Unarchive the attachment first.");
    }

    const fileType = (attachment.fileUpload.fileType || "").toLowerCase();
    const filename = (attachment.fileUpload.fileName || "").toLowerCase();

    let previewType: "image" | "pdf" | "csv" | "text" | "other" = "other";

    if (fileType.startsWith("image/") || /\.(png|jpe?g|gif|webp|svg)$/i.test(filename)) {
      previewType = "image";
    } else if (fileType === "application/pdf" || filename.endsWith(".pdf")) {
      previewType = "pdf";
    } else if (fileType === "text/csv" || filename.endsWith(".csv")) {
      previewType = "csv";
    } else if (
      fileType.startsWith("text/") ||
      fileType === "application/json" ||
      /\.(txt|md|json|log|xml|yaml|yml)$/i.test(filename)
    ) {
      previewType = "text";
    }

    const previewUrl = await getS3SignedDownloadUrl(attachment.fileUpload.s3Key, 15 * 60);

    return {
      attachmentId: attachment.id,
      fileUploadId: attachment.fileUploadId,
      filename: attachment.fileUpload.fileName,
      mimeType: attachment.fileUpload.fileType,
      size: attachment.fileUpload.fileSize,
      previewType,
      previewSupported: previewType !== "other",
      previewUrl,
      metadata: attachment.metadata,
      entityType: attachment.entityType,
      entityId: attachment.entityId,
      createdAt: attachment.createdAt,
      updatedAt: attachment.updatedAt,
    };
  }
}
