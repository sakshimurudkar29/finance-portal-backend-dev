import { AttachmentTargetType, ProjectMemberRole } from "@prisma/client";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { ProjectContainerService } from "../projectContainer.service";

export class AttachmentAuthorizationService {
  /**
   * Validate that the target entity exists, belongs to the organization,
   * and that the user has permission to access it (including project-level RBAC if applicable).
   */
  public static async validateTargetEntityAccess(
    organizationId: string,
    entityType: AttachmentTargetType,
    entityId: string,
    userId?: string,
    userRole?: string,
    requiredRole?: ProjectMemberRole
  ) {
    if (!organizationId || !entityId) {
      throw AppError.badRequest("Organization ID and Target Entity ID are required");
    }

    switch (entityType) {
      case AttachmentTargetType.PROJECT: {
        const project = await ProjectContainerService.validateProjectAccess(
          organizationId,
          entityId,
          userId,
          userRole,
          requiredRole
        );
        return { entityType, entityId, entity: project };
      }

      case AttachmentTargetType.TASK: {
        const task = await prisma.task.findFirst({
          where: {
            id: entityId,
            organizationId,
          },
        });

        if (!task) {
          throw AppError.notFound("Task not found or belongs to another organization");
        }

        // If the task belongs to a project, enforce project-level access and RBAC
        if (task.projectId) {
          await ProjectContainerService.validateProjectAccess(
            organizationId,
            task.projectId,
            userId,
            userRole,
            requiredRole
          );
        }

        return { entityType, entityId, entity: task };
      }

      case AttachmentTargetType.PAGE: {
        const page = await prisma.workspacePage.findFirst({
          where: {
            id: entityId,
            organizationId,
          },
        });

        if (!page) {
          throw AppError.notFound("Page not found or belongs to another organization");
        }

        // If the page belongs to a project, enforce project-level access and RBAC
        if (page.projectId) {
          await ProjectContainerService.validateProjectAccess(
            organizationId,
            page.projectId,
            userId,
            userRole,
            requiredRole
          );
        }

        return { entityType, entityId, entity: page };
      }

      default:
        throw AppError.badRequest(`Unsupported entity type: ${entityType}`);
    }
  }

  /**
   * Validate that an attachment exists, belongs to the organization,
   * its associated FileUpload belongs to the organization,
   * and the user is authorized to access the underlying target entity.
   */
  public static async validateAttachmentAccess(
    organizationId: string,
    attachmentId: string,
    userId?: string,
    userRole?: string,
    requiredRole?: ProjectMemberRole
  ) {
    if (!attachmentId) {
      throw AppError.badRequest("Attachment ID is required");
    }

    const attachment = await prisma.attachment.findFirst({
      where: {
        id: attachmentId,
        organizationId,
      },
      include: {
        fileUpload: true,
      },
    });

    if (!attachment) {
      throw AppError.notFound("Attachment not found or belongs to another organization");
    }

    // Verify FileUpload multi-tenant alignment
    if (!attachment.fileUpload || attachment.fileUpload.organizationId !== organizationId) {
      throw AppError.forbidden("Underlying file upload does not belong to your organization");
    }

    // Verify Target Entity multi-tenant alignment and RBAC
    await this.validateTargetEntityAccess(
      organizationId,
      attachment.entityType,
      attachment.entityId,
      userId,
      userRole,
      requiredRole
    );

    return attachment;
  }
}

