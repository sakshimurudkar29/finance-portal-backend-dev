import { prisma } from "../../lib/prisma";
import { AppError } from "../../shared/error";
import { CreatePipelineInput, QueryPipelineInput, UpdatePipelineInput } from "../../validators/pipeline.validator";

export interface PipelineStageResponse {
  id: string;
  pipelineId: string;
  name: string;
  description: string | null;
  order: number;
  position: number;
  requiredFields: any;
  entryCriteria: any;
  exitCriteria: any;
  validationRules: any;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PipelineResponse {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  product: string | null;
  region: string | null;
  businessUnit: string | null;
  salesMotion: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  stages: PipelineStageResponse[];
}

export class PipelineService {
  /**
   * Helper to format a stage with both order and position
   */
  public static formatStage(stage: any): PipelineStageResponse {
    return {
      id: stage.id,
      pipelineId: stage.pipelineId,
      name: stage.name,
      description: stage.description ?? null,
      order: stage.order,
      position: stage.order,
      requiredFields: stage.requiredFields ?? [],
      entryCriteria: stage.entryCriteria ?? [],
      exitCriteria: stage.exitCriteria ?? [],
      validationRules: stage.validationRules ?? [],
      isActive: stage.isActive,
      createdAt: stage.createdAt,
      updatedAt: stage.updatedAt,
    };
  }

  /**
   * Helper to format a pipeline with ordered stages
   */
  public static formatPipeline(pipeline: any): PipelineResponse {
    const rawStages = pipeline.stages || [];
    const sortedStages = [...rawStages].sort((a, b) => a.order - b.order);
    return {
      id: pipeline.id,
      organizationId: pipeline.organizationId,
      name: pipeline.name,
      description: pipeline.description ?? null,
      product: pipeline.product ?? null,
      region: pipeline.region ?? null,
      businessUnit: pipeline.businessUnit ?? null,
      salesMotion: pipeline.salesMotion ?? null,
      isActive: pipeline.isActive,
      createdAt: pipeline.createdAt,
      updatedAt: pipeline.updatedAt,
      stages: sortedStages.map(this.formatStage),
    };
  }

  /**
   * Create a new pipeline with optional initial stages
   */
  public static async createPipeline(
    organizationId: string,
    input: CreatePipelineInput,
    _userId?: string
  ): Promise<PipelineResponse> {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required to create a pipeline");
    }

    const { stages, ...pipelineData } = input;

    // Use transaction if initial stages are provided
    if (stages && stages.length > 0) {
      const created = await prisma.$transaction(async (tx) => {
        const pipeline = await tx.pipeline.create({
          data: {
            organizationId,
            name: pipelineData.name,
            description: pipelineData.description ?? null,
            product: pipelineData.product ?? null,
            region: pipelineData.region ?? null,
            businessUnit: pipelineData.businessUnit ?? null,
            salesMotion: pipelineData.salesMotion ?? null,
            isActive: pipelineData.isActive ?? true,
          },
        });

        // Insert initial stages with guaranteed sequential ordering
        for (let i = 0; i < stages.length; i++) {
          const stageInput = stages[i];
          const assignedOrder = stageInput.order ?? i + 1;
          await tx.pipelineStage.create({
            data: {
              pipelineId: pipeline.id,
              name: stageInput.name,
              description: stageInput.description ?? null,
              order: assignedOrder,
              requiredFields: stageInput.requiredFields ?? [],
              entryCriteria: stageInput.entryCriteria ?? [],
              exitCriteria: stageInput.exitCriteria ?? [],
              validationRules: stageInput.validationRules ?? [],
              isActive: stageInput.isActive ?? true,
            },
          });
        }

        return tx.pipeline.findUnique({
          where: { id: pipeline.id },
          include: { stages: { orderBy: { order: "asc" } } },
        });
      });

      return this.formatPipeline(created);
    }

    const created = await prisma.pipeline.create({
      data: {
        organizationId,
        name: pipelineData.name,
        description: pipelineData.description ?? null,
        product: pipelineData.product ?? null,
        region: pipelineData.region ?? null,
        businessUnit: pipelineData.businessUnit ?? null,
        salesMotion: pipelineData.salesMotion ?? null,
        isActive: pipelineData.isActive ?? true,
      },
      include: { stages: { orderBy: { order: "asc" } } },
    });

    return this.formatPipeline(created);
  }

  /**
   * List pipelines scoped to the authenticated organization
   */
  public static async listPipelines(
    organizationId: string,
    query: QueryPipelineInput
  ): Promise<{ pipelines: PipelineResponse[]; total: number; page: number; limit: number }> {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }

    const where: any = { organizationId };

    if (query.product) {
      where.product = query.product;
    }
    if (query.region) {
      where.region = query.region;
    }
    if (query.businessUnit) {
      where.businessUnit = query.businessUnit;
    }
    if (query.salesMotion) {
      where.salesMotion = query.salesMotion;
    }
    if (query.isActive !== undefined) {
      where.isActive = query.isActive;
    }

    const page = query.page || 1;
    const limit = Math.min(query.limit || 50, 100);
    const skip = (page - 1) * limit;

    const [total, records] = await Promise.all([
      prisma.pipeline.count({ where }),
      prisma.pipeline.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: { stages: { orderBy: { order: "asc" } } },
      }),
    ]);

    return {
      pipelines: records.map((p) => this.formatPipeline(p)),
      total,
      page,
      limit,
    };
  }

  /**
   * Get single pipeline details with ordered stages and rules
   */
  public static async getPipelineById(
    organizationId: string,
    pipelineId: string
  ): Promise<PipelineResponse> {
    if (!organizationId) {
      throw AppError.badRequest("Organization context is required");
    }
    if (!pipelineId) {
      throw AppError.badRequest("Pipeline ID is required");
    }

    const pipeline = await prisma.pipeline.findFirst({
      where: {
        id: pipelineId,
        organizationId,
      },
      include: {
        stages: {
          orderBy: { order: "asc" },
        },
      },
    });

    if (!pipeline) {
      throw AppError.notFound(`Pipeline with ID '${pipelineId}' not found or belongs to another organization`);
    }

    return this.formatPipeline(pipeline);
  }

  /**
   * Update pipeline configuration with tenant isolation
   */
  public static async updatePipeline(
    organizationId: string,
    pipelineId: string,
    input: UpdatePipelineInput
  ): Promise<PipelineResponse> {
    // 1. Verify existence and tenant ownership
    await this.getPipelineById(organizationId, pipelineId);

    const updateData: any = {};
    if (input.name !== undefined) updateData.name = input.name;
    if (input.description !== undefined) updateData.description = input.description;
    if (input.product !== undefined) updateData.product = input.product;
    if (input.region !== undefined) updateData.region = input.region;
    if (input.businessUnit !== undefined) updateData.businessUnit = input.businessUnit;
    if (input.salesMotion !== undefined) updateData.salesMotion = input.salesMotion;
    if (input.isActive !== undefined) updateData.isActive = input.isActive;

    const updated = await prisma.pipeline.update({
      where: { id: pipelineId },
      data: updateData,
      include: {
        stages: {
          orderBy: { order: "asc" },
        },
      },
    });

    return this.formatPipeline(updated);
  }

  /**
   * Delete or deactivate pipeline
   */
  public static async deletePipeline(
    organizationId: string,
    pipelineId: string
  ): Promise<{ success: boolean; message: string; id: string }> {
    // 1. Verify existence and tenant ownership
    await this.getPipelineById(organizationId, pipelineId);

    // 2. Check if active deals are associated with this pipeline
    const dealCount = await prisma.deal.count({
      where: { pipelineId },
    });

    if (dealCount > 0) {
      // Soft-deactivate if deals exist to maintain data integrity
      await prisma.pipeline.update({
        where: { id: pipelineId },
        data: { isActive: false },
      });
      return {
        success: true,
        message: `Pipeline '${pipelineId}' has ${dealCount} associated deals and was deactivated`,
        id: pipelineId,
      };
    }

    // Delete if no deals attached
    await prisma.pipeline.delete({
      where: { id: pipelineId },
    });

    return {
      success: true,
      message: `Pipeline '${pipelineId}' was successfully deleted`,
      id: pipelineId,
    };
  }
}

