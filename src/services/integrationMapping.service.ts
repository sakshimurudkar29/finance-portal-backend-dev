import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { AppError, ErrorCode } from "../shared/error";
import { IntegrationProvider } from "../types/integration";
import { PROVIDER_SCHEMAS } from "../integrations/providerSchemas";
import {
  findTargetEntity,
  findTargetField,
  getRequiredTargetFields,
  TARGET_SCHEMAS,
} from "../integrations/targetSchemas";
import {
  CreateMappingInput,
  MappingStatus,
  TransformationConfig,
  UpdateMappingInput,
} from "../validators/integrationMapping.validator";
import {
  TransformationEngine,
  TransformationPreviewDTO,
} from "../integrations/transformationEngine";

export interface FieldMappingItemDTO {
  id: string;
  integrationId: string;
  organizationId: string;
  sourceEntity: string;
  sourceField: string;
  targetEntity: string;
  targetField: string;
  status: MappingStatus;
  confidence: number;
  required: boolean;
  transformation: TransformationConfig;
  createdAt: string;
  updatedAt: string;
}

export interface ListMappingsQuery {
  sourceEntity?: string;
  targetEntity?: string;
  status?: MappingStatus;
}

export class IntegrationMappingService {
  /**
   * Helper to check RBAC permissions for mapping operations.
   */
  private static checkPermission(userRole: string | null | undefined, action: "view" | "configure") {
    if (!userRole) return;
    const privilegedRoles = ["SUPER_ADMIN", "ADMIN", "ORG_ADMIN", "MANAGER"];
    if (action === "configure" && !privilegedRoles.includes(userRole)) {
      throw AppError.forbidden("You do not have permission to configure integration mappings");
    }
  }

  /**
   * Create a new field mapping scoped to an integration and tenant.
   */
  public static async createMapping(
    organizationId: string,
    integrationId: string,
    data: CreateMappingInput,
    userRole?: string | null
  ): Promise<{ mapping: FieldMappingItemDTO }> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context is required", 400);
    }
    this.checkPermission(userRole, "configure");

    // 1. Verify integration exists and belongs to the authenticated organization
    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(
        ErrorCode.NOT_FOUND,
        "Integration not found or does not belong to this organization",
        404
      );
    }

    const provider = integration.provider as IntegrationProvider;

    // 2. Validate source entity & field against provider schema
    const providerEntities = PROVIDER_SCHEMAS[provider] || [];
    const sourceEntityDef = providerEntities.find(
      (e) => e.name.toLowerCase() === data.sourceEntity.trim().toLowerCase()
    );

    if (!sourceEntityDef) {
      throw AppError.badRequest(
        `Source entity '${data.sourceEntity}' is not supported for provider ${provider}. Supported entities: ${providerEntities.map((e) => e.name).join(", ")}`
      );
    }

    const sourceFieldDef = sourceEntityDef.fields.find(
      (f) => f.name.toLowerCase() === data.sourceField.trim().toLowerCase()
    );

    if (!sourceFieldDef) {
      throw AppError.badRequest(
        `Source field '${data.sourceField}' does not exist on entity '${sourceEntityDef.name}' for provider ${provider}. Available fields: ${sourceEntityDef.fields.map((f) => f.name).join(", ")}`
      );
    }

    // 3. Validate target entity & field against Zyoris target schemas
    const targetEntityDef = findTargetEntity(data.targetEntity);
    if (!targetEntityDef) {
      throw AppError.badRequest(
        `Target entity '${data.targetEntity}' is not a valid Zyoris target entity. Supported target entities: ${Object.keys(TARGET_SCHEMAS).join(", ")}`
      );
    }

    const targetFieldDef = findTargetField(targetEntityDef, data.targetField);
    if (!targetFieldDef) {
      throw AppError.badRequest(
        `Target field '${data.targetField}' does not exist on target entity '${targetEntityDef.name}'. Available fields: ${targetEntityDef.fields.map((f) => f.name).join(", ")}`
      );
    }

    // Authoritative required-field determination from target schema
    const isRequired = targetFieldDef.isRequired;
    const canonicalSourceEntity = sourceEntityDef.name;
    const canonicalSourceField = sourceFieldDef.name;
    const canonicalTargetEntity = targetEntityDef.name;
    const canonicalTargetField = targetFieldDef.name;

    // 4. Persistence: Upsert IntegrationMapping container and append/update field mapping item
    const mappingId = `map_${crypto.randomBytes(12).toString("hex")}`;
    const nowIso = new Date().toISOString();

    const newMappingItem: FieldMappingItemDTO = {
      id: mappingId,
      integrationId,
      organizationId,
      sourceEntity: canonicalSourceEntity,
      sourceField: canonicalSourceField,
      targetEntity: canonicalTargetEntity,
      targetField: canonicalTargetField,
      status: data.status ?? "ACTIVE",
      confidence: data.confidence ?? 1.0,
      required: isRequired,
      transformation: data.transformation ?? { type: "none" },
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await prisma.$transaction(async (tx) => {
      const container = await tx.integrationMapping.findUnique({
        where: {
          organizationId_integrationId_sourceEntity_targetEntity_direction: {
            organizationId,
            integrationId,
            sourceEntity: canonicalSourceEntity,
            targetEntity: canonicalTargetEntity,
            direction: "INBOUND",
          },
        },
      });

      let items: FieldMappingItemDTO[] = [];
      if (container && Array.isArray(container.fieldMappings)) {
        items = (container.fieldMappings as unknown as FieldMappingItemDTO[]).filter(
          (m) => !(m.sourceField === canonicalSourceField && m.targetField === canonicalTargetField)
        );
      }

      items.push(newMappingItem);

      await tx.integrationMapping.upsert({
        where: {
          organizationId_integrationId_sourceEntity_targetEntity_direction: {
            organizationId,
            integrationId,
            sourceEntity: canonicalSourceEntity,
            targetEntity: canonicalTargetEntity,
            direction: "INBOUND",
          },
        },
        create: {
          organizationId,
          integrationId,
          sourceEntity: canonicalSourceEntity,
          targetEntity: canonicalTargetEntity,
          direction: "INBOUND",
          fieldMappings: items as any,
          isActive: true,
        },
        update: {
          fieldMappings: items as any,
          isActive: true,
          updatedAt: new Date(),
        },
      });
    });

    return { mapping: newMappingItem };
  }

  /**
   * List all field mappings for an integration.
   */
  public static async listMappings(
    organizationId: string,
    integrationId: string,
    query?: ListMappingsQuery,
    userRole?: string | null
  ): Promise<{ mappings: FieldMappingItemDTO[]; total: number }> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context is required", 400);
    }
    this.checkPermission(userRole, "view");

    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const containers = await prisma.integrationMapping.findMany({
      where: {
        organizationId,
        integrationId,
        ...(query?.sourceEntity ? { sourceEntity: query.sourceEntity } : {}),
        ...(query?.targetEntity ? { targetEntity: query.targetEntity } : {}),
      },
    });

    const allItems: FieldMappingItemDTO[] = [];
    for (const container of containers) {
      if (Array.isArray(container.fieldMappings)) {
        for (const item of container.fieldMappings as unknown as FieldMappingItemDTO[]) {
          if (!query?.status || item.status === query.status) {
            if (!query?.sourceEntity || item.sourceEntity.toLowerCase() === query.sourceEntity.toLowerCase()) {
              if (!query?.targetEntity || item.targetEntity.toLowerCase() === query.targetEntity.toLowerCase()) {
                allItems.push(item);
              }
            }
          }
        }
      }
    }

    return { mappings: allItems, total: allItems.length };
  }

  /**
   * Get single field mapping by mappingId.
   */
  public static async getMappingById(
    organizationId: string,
    integrationId: string,
    mappingId: string,
    userRole?: string | null
  ): Promise<{ mapping: FieldMappingItemDTO }> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context is required", 400);
    }
    this.checkPermission(userRole, "view");

    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const containers = await prisma.integrationMapping.findMany({
      where: { organizationId, integrationId },
    });

    for (const container of containers) {
      if (Array.isArray(container.fieldMappings)) {
        const found = (container.fieldMappings as unknown as FieldMappingItemDTO[]).find(
          (m) => m.id === mappingId
        );
        if (found) {
          return { mapping: found };
        }
      }
    }

    throw new AppError(
      ErrorCode.MAPPING_NOT_FOUND,
      `Field mapping with ID '${mappingId}' not found for this integration`,
      404
    );
  }

  /**
   * Update an existing field mapping.
   */
  public static async updateMapping(
    organizationId: string,
    integrationId: string,
    mappingId: string,
    data: UpdateMappingInput,
    userRole?: string | null
  ): Promise<{ mapping: FieldMappingItemDTO }> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context is required", 400);
    }
    this.checkPermission(userRole, "configure");

    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const provider = integration.provider as IntegrationProvider;

    // Find the container containing this mappingId
    const containers = await prisma.integrationMapping.findMany({
      where: { organizationId, integrationId },
    });

    let targetContainer: any = null;
    let existingItem: FieldMappingItemDTO | null = null;

    for (const container of containers) {
      if (Array.isArray(container.fieldMappings)) {
        const found = (container.fieldMappings as unknown as FieldMappingItemDTO[]).find(
          (m) => m.id === mappingId
        );
        if (found) {
          targetContainer = container;
          existingItem = found;
          break;
        }
      }
    }

    if (!targetContainer || !existingItem) {
      throw new AppError(
        ErrorCode.MAPPING_NOT_FOUND,
        `Field mapping with ID '${mappingId}' not found for this integration`,
        404
      );
    }

    // Validate new source entity/field if provided
    const sourceEntityName = data.sourceEntity ?? existingItem.sourceEntity;
    const sourceFieldName = data.sourceField ?? existingItem.sourceField;
    const providerEntities = PROVIDER_SCHEMAS[provider] || [];
    const sourceEntityDef = providerEntities.find(
      (e) => e.name.toLowerCase() === sourceEntityName.trim().toLowerCase()
    );

    if (!sourceEntityDef) {
      throw AppError.badRequest(
        `Source entity '${sourceEntityName}' is not supported for provider ${provider}`
      );
    }

    const sourceFieldDef = sourceEntityDef.fields.find(
      (f) => f.name.toLowerCase() === sourceFieldName.trim().toLowerCase()
    );

    if (!sourceFieldDef) {
      throw AppError.badRequest(
        `Source field '${sourceFieldName}' does not exist on entity '${sourceEntityDef.name}' for provider ${provider}`
      );
    }

    // Validate new target entity/field if provided
    const targetEntityName = data.targetEntity ?? existingItem.targetEntity;
    const targetFieldName = data.targetField ?? existingItem.targetField;
    const targetEntityDef = findTargetEntity(targetEntityName);

    if (!targetEntityDef) {
      throw AppError.badRequest(
        `Target entity '${targetEntityName}' is not a valid Zyoris target entity`
      );
    }

    const targetFieldDef = findTargetField(targetEntityDef, targetFieldName);
    if (!targetFieldDef) {
      throw AppError.badRequest(
        `Target field '${targetFieldName}' does not exist on target entity '${targetEntityDef.name}'`
      );
    }

    const isRequired = targetFieldDef.isRequired;

    // Construct updated item
    const updatedItem: FieldMappingItemDTO = {
      ...existingItem,
      sourceEntity: sourceEntityDef.name,
      sourceField: sourceFieldDef.name,
      targetEntity: targetEntityDef.name,
      targetField: targetFieldDef.name,
      status: data.status ?? existingItem.status,
      confidence: data.confidence !== undefined ? data.confidence : existingItem.confidence,
      required: isRequired,
      transformation: data.transformation ?? existingItem.transformation,
      updatedAt: new Date().toISOString(),
    };

    const updatedItems = (targetContainer.fieldMappings as unknown as FieldMappingItemDTO[]).map(
      (m) => (m.id === mappingId ? updatedItem : m)
    );

    await prisma.integrationMapping.update({
      where: { id: targetContainer.id },
      data: {
        fieldMappings: updatedItems as any,
        updatedAt: new Date(),
      },
    });

    return { mapping: updatedItem };
  }

  /**
   * Delete a field mapping by mappingId.
   */
  public static async deleteMapping(
    organizationId: string,
    integrationId: string,
    mappingId: string,
    userRole?: string | null
  ): Promise<{ success: boolean; message: string }> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context is required", 400);
    }
    this.checkPermission(userRole, "configure");

    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    const containers = await prisma.integrationMapping.findMany({
      where: { organizationId, integrationId },
    });

    let targetContainer: any = null;
    let found = false;

    for (const container of containers) {
      if (Array.isArray(container.fieldMappings)) {
        const items = container.fieldMappings as unknown as FieldMappingItemDTO[];
        if (items.some((m) => m.id === mappingId)) {
          targetContainer = container;
          found = true;
          break;
        }
      }
    }

    if (!targetContainer || !found) {
      throw new AppError(
        ErrorCode.MAPPING_NOT_FOUND,
        `Field mapping with ID '${mappingId}' not found for this integration`,
        404
      );
    }

    const remainingItems = (targetContainer.fieldMappings as unknown as FieldMappingItemDTO[]).filter(
      (m) => m.id !== mappingId
    );

    await prisma.integrationMapping.update({
      where: { id: targetContainer.id },
      data: {
        fieldMappings: remainingItems as any,
        updatedAt: new Date(),
      },
    });

    return { success: true, message: "Mapping deleted successfully" };
  }

  /**
   * Validate required target fields before activation.
   * Ensures that all required fields of mapped target entities are mapped or explicitly handled.
   */
  public static async validateRequiredFieldsForActivation(
    organizationId: string,
    integrationId: string
  ): Promise<void> {
    if (!prisma.integrationMapping?.findMany) {
      return;
    }

    const containers = await prisma.integrationMapping.findMany({
      where: { organizationId, integrationId },
    });

    if (!containers || containers.length === 0) {
      return; // No mapping configurations defined yet
    }

    // Collect all active mappings grouped by targetEntity
    const activeMappingsByTarget = new Map<string, FieldMappingItemDTO[]>();

    for (const container of containers) {
      if (Array.isArray(container.fieldMappings)) {
        for (const item of container.fieldMappings as unknown as FieldMappingItemDTO[]) {
          if (item.status === "ACTIVE") {
            const list = activeMappingsByTarget.get(item.targetEntity) || [];
            list.push(item);
            activeMappingsByTarget.set(item.targetEntity, list);
          }
        }
      }
    }

    // If there are target entities being mapped, check every target entity
    for (const [targetEntity, mappings] of activeMappingsByTarget.entries()) {
      const requiredFields = getRequiredTargetFields(targetEntity);
      if (requiredFields.length === 0) continue;

      const mappedTargetFields = new Set<string>();
      for (const m of mappings) {
        // A required target field is considered mapped if:
        // 1. It has an active source field mapped to it, OR
        // 2. It has an explicit default/transformation handling (e.g. defaultValue defined or transformation type != 'none')
        if (
          m.sourceField ||
          (m.transformation as any)?.defaultValue !== undefined ||
          (m.transformation as any)?.value !== undefined ||
          m.transformation?.type !== "none"
        ) {
          mappedTargetFields.add(m.targetField.toLowerCase());
        }
      }

      const missingFields = requiredFields.filter(
        (reqField) => !mappedTargetFields.has(reqField.toLowerCase())
      );

      if (missingFields.length > 0) {
        throw new AppError(
          ErrorCode.REQUIRED_FIELDS_UNMAPPED,
          `Integration cannot be activated: required target fields for entity '${targetEntity}' are not mapped or explicitly handled: ${missingFields.join(", ")}`,
          400,
          {
            targetEntity,
            missingFields,
          }
        );
      }
    }
  }

  /**
   * Preview a transformation against a sample input value.
   */
  public static async previewTransformation(
    organizationId: string,
    integrationId: string,
    data: { transformation: TransformationConfig; value: unknown },
    userRole?: string | null
  ): Promise<TransformationPreviewDTO> {
    if (!organizationId) {
      throw new AppError(ErrorCode.ORGANIZATION_REQUIRED, "Organization context is required", 400);
    }
    this.checkPermission(userRole, "view");

    const integration = await prisma.integration.findFirst({
      where: { id: integrationId, organizationId },
    });

    if (!integration) {
      throw new AppError(ErrorCode.NOT_FOUND, "Integration not found", 404);
    }

    return TransformationEngine.preview(data.transformation, data.value);
  }
}


