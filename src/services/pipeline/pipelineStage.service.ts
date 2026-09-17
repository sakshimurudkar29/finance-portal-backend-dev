import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { CreateStageInput, ReorderStagesInput, UpdateStageInput } from "../../validators/pipeline.validator";
import { PipelineService, PipelineStageResponse } from "./pipeline.service";

export class PipelineStageService {
  /**
   * Create a new stage for a pipeline with persistent ordering and rules
   */
  public static async createStage(
    organizationId: string,
    pipelineId: string,
    input: CreateStageInput
  ): Promise<PipelineStageResponse> {
    // 1. Verify pipeline exists and belongs to the authenticated organization
    await PipelineService.getPipelineById(organizationId, pipelineId);

    // 2. Determine persistent order position
    let targetOrder = input.order;
    if (targetOrder === undefined || targetOrder === null) {
      const maxStage = await prisma.pipelineStage.findFirst({
        where: { pipelineId },
        orderBy: { order: "desc" },
        select: { order: true },
      });
      targetOrder = (maxStage?.order ?? 0) + 1;
    } else {
      // If explicit order is specified, shift existing stages >= targetOrder inside transaction
      const conflicting = await prisma.pipelineStage.findFirst({
        where: { pipelineId, order: targetOrder },
      });

      if (conflicting) {
        await prisma.$transaction(async (tx) => {
          // Increment orders of all subsequent stages
          const subsequentStages = await tx.pipelineStage.findMany({
            where: { pipelineId, order: { gte: targetOrder } },
            orderBy: { order: "desc" },
          });

          for (const s of subsequentStages) {
            await tx.pipelineStage.update({
              where: { id: s.id },
              data: { order: s.order + 1 },
            });
          }
        });
      }
    }

    // 3. Create the stage with criteria and validation rules
    const created = await prisma.pipelineStage.create({
      data: {
        pipelineId,
        name: input.name,
        description: input.description ?? null,
        order: targetOrder,
        requiredFields: input.requiredFields ?? [],
        entryCriteria: input.entryCriteria ?? [],
        exitCriteria: input.exitCriteria ?? [],
        validationRules: input.validationRules ?? [],
        isActive: input.isActive ?? true,
      },
    });

    return PipelineService.formatStage(created);
  }

  /**
   * List all stages for a pipeline in persistent order
   */
  public static async listStages(
    organizationId: string,
    pipelineId: string
  ): Promise<PipelineStageResponse[]> {
    // Verify pipeline exists and belongs to the authenticated organization
    await PipelineService.getPipelineById(organizationId, pipelineId);

    const stages = await prisma.pipelineStage.findMany({
      where: { pipelineId },
      orderBy: { order: "asc" },
    });

    return stages.map(PipelineService.formatStage);
  }

  /**
   * Get single stage details with tenant and pipeline verification
   */
  public static async getStageById(
    organizationId: string,
    pipelineId: string,
    stageId: string
  ): Promise<PipelineStageResponse> {
    // Verify pipeline belongs to the organization
    await PipelineService.getPipelineById(organizationId, pipelineId);

    const stage = await prisma.pipelineStage.findFirst({
      where: {
        id: stageId,
        pipelineId,
      },
    });

    if (!stage) {
      throw AppError.notFound(`Pipeline stage '${stageId}' not found in pipeline '${pipelineId}'`);
    }

    return PipelineService.formatStage(stage);
  }

  /**
   * Update a pipeline stage and its criteria/rules
   */
  public static async updateStage(
    organizationId: string,
    pipelineId: string,
    stageId: string,
    input: UpdateStageInput
  ): Promise<PipelineStageResponse> {
    // 1. Verify existence and tenant scope
    const existing = await this.getStageById(organizationId, pipelineId, stageId);

    const updateData: any = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.description !== undefined) updateData.description = input.description;
    if (input.requiredFields !== undefined) updateData.requiredFields = input.requiredFields;
    if (input.entryCriteria !== undefined) updateData.entryCriteria = input.entryCriteria;
    if (input.exitCriteria !== undefined) updateData.exitCriteria = input.exitCriteria;
    if (input.validationRules !== undefined) updateData.validationRules = input.validationRules;
    if (input.isActive !== undefined) updateData.isActive = input.isActive;

    // Handle order repositioning if specified and different from current order
    if (input.order !== undefined && input.order !== existing.order) {
      const targetOrder = input.order;

      await prisma.$transaction(async (tx) => {
        // Fetch all stages in the pipeline
        const allStages = await tx.pipelineStage.findMany({
          where: { pipelineId },
          orderBy: { order: "asc" },
        });

        // Filter out current stage
        const otherStages = allStages.filter((s) => s.id !== stageId);

        // Re-insert current stage at target position
        otherStages.splice(targetOrder - 1, 0, { ...existing, order: targetOrder } as any);

        // Update all stages with sequential 1..N order
        for (let idx = 0; idx < otherStages.length; idx++) {
          await tx.pipelineStage.update({
            where: { id: otherStages[idx].id },
            data: {
              order: idx + 1,
              ...(otherStages[idx].id === stageId ? updateData : {}),
            },
          });
        }
      });

      return this.getStageById(organizationId, pipelineId, stageId);
    }

    // Direct update without order change
    const updated = await prisma.pipelineStage.update({
      where: { id: stageId },
      data: updateData,
    });

    return PipelineService.formatStage(updated);
  }

  /**
   * Delete a pipeline stage and re-index remaining stages
   */
  public static async deleteStage(
    organizationId: string,
    pipelineId: string,
    stageId: string
  ): Promise<{ success: boolean; message: string; id: string }> {
    // Verify existence and tenant scope
    await this.getStageById(organizationId, pipelineId, stageId);

    // Delete stage and re-index remaining stages inside transaction
    await prisma.$transaction(async (tx) => {
      await tx.pipelineStage.delete({
        where: { id: stageId },
      });

      // Re-index remaining stages to ensure contiguous 1..N order
      const remaining = await tx.pipelineStage.findMany({
        where: { pipelineId },
        orderBy: { order: "asc" },
      });

      for (let idx = 0; idx < remaining.length; idx++) {
        if (remaining[idx].order !== idx + 1) {
          await tx.pipelineStage.update({
            where: { id: remaining[idx].id },
            data: { order: idx + 1 },
          });
        }
      }
    });

    return {
      success: true,
      message: `Stage '${stageId}' was successfully deleted`,
      id: stageId,
    };
  }

  /**
   * Reorder stages transactionally and persist new positions
   */
  public static async reorderStages(
    organizationId: string,
    pipelineId: string,
    input: ReorderStagesInput
  ): Promise<PipelineStageResponse[]> {
    // 1. Verify pipeline ownership
    await PipelineService.getPipelineById(organizationId, pipelineId);

    // 2. Fetch existing stages in the pipeline
    const existingStages = await prisma.pipelineStage.findMany({
      where: { pipelineId },
      select: { id: true, name: true, order: true },
    });

    const existingMap = new Map<string, typeof existingStages[0]>();
    for (const s of existingStages) {
      existingMap.set(s.id, s);
    }

    // 3. Resolve target ordering
    let targetOrders: { stageId: string; order: number }[] = [];

    if (input.stageOrders && input.stageOrders.length > 0) {
      targetOrders = input.stageOrders;
    } else if (input.stageIds && input.stageIds.length > 0) {
      targetOrders = input.stageIds.map((stageId, index) => ({
        stageId,
        order: index + 1,
      }));
    }

    // 4. Validate all stage IDs belong to this pipeline
    for (const item of targetOrders) {
      if (!existingMap.has(item.stageId)) {
        throw AppError.badRequest(
          `Stage ID '${item.stageId}' does not belong to pipeline '${pipelineId}' or does not exist`
        );
      }
    }

    // 5. Check for duplicate stage IDs in reorder payload
    const seenStageIds = new Set<string>();
    for (const item of targetOrders) {
      if (seenStageIds.has(item.stageId)) {
        throw AppError.badRequest(`Duplicate stage ID '${item.stageId}' in reorder payload`);
      }
      seenStageIds.add(item.stageId);
    }

    // 6. Check for duplicate order values
    const seenOrders = new Set<number>();
    for (const item of targetOrders) {
      if (seenOrders.has(item.order)) {
        throw AppError.badRequest(`Duplicate stage position/order '${item.order}' in reorder payload`);
      }
      seenOrders.add(item.order);
    }

    // 7. Execute atomic update inside transaction
    await prisma.$transaction(async (tx) => {
      for (const item of targetOrders) {
        await tx.pipelineStage.update({
          where: { id: item.stageId },
          data: { order: item.order },
        });
      }
    });

    // 8. Return updated stages in ascending order
    return this.listStages(organizationId, pipelineId);
  }
}

