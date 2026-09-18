-- CreateTable Pipeline
CREATE TABLE "Pipeline" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "product" TEXT,
    "region" TEXT,
    "businessUnit" TEXT,
    "salesMotion" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pipeline_pkey" PRIMARY KEY ("id")
);

-- CreateTable PipelineStage
CREATE TABLE "PipelineStage" (
    "id" TEXT NOT NULL,
    "pipelineId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "order" INTEGER NOT NULL,
    "requiredFields" JSONB NOT NULL DEFAULT '[]',
    "entryCriteria" JSONB NOT NULL DEFAULT '[]',
    "exitCriteria" JSONB NOT NULL DEFAULT '[]',
    "validationRules" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PipelineStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable PipelineStageRule
CREATE TABLE "PipelineStageRule" (
    "id" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT,
    "description" TEXT,
    "ruleConfig" JSONB NOT NULL DEFAULT '{}',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PipelineStageRule_pkey" PRIMARY KEY ("id")
);

-- AlterTable Deal (Additive optional relations)
ALTER TABLE "Deal" ADD COLUMN "pipelineId" TEXT;
ALTER TABLE "Deal" ADD COLUMN "pipelineStageId" TEXT;

-- CreateIndex Pipeline
CREATE INDEX "Pipeline_organizationId_idx" ON "Pipeline"("organizationId");
CREATE INDEX "Pipeline_organizationId_isActive_idx" ON "Pipeline"("organizationId", "isActive");
CREATE INDEX "Pipeline_organizationId_product_idx" ON "Pipeline"("organizationId", "product");
CREATE INDEX "Pipeline_organizationId_region_idx" ON "Pipeline"("organizationId", "region");
CREATE INDEX "Pipeline_organizationId_businessUnit_idx" ON "Pipeline"("organizationId", "businessUnit");
CREATE INDEX "Pipeline_organizationId_salesMotion_idx" ON "Pipeline"("organizationId", "salesMotion");

-- CreateIndex PipelineStage
CREATE INDEX "PipelineStage_pipelineId_idx" ON "PipelineStage"("pipelineId");
CREATE INDEX "PipelineStage_pipelineId_order_idx" ON "PipelineStage"("pipelineId", "order");
CREATE INDEX "PipelineStage_pipelineId_isActive_idx" ON "PipelineStage"("pipelineId", "isActive");

-- CreateIndex PipelineStageRule
CREATE INDEX "PipelineStageRule_stageId_idx" ON "PipelineStageRule"("stageId");
CREATE INDEX "PipelineStageRule_stageId_type_idx" ON "PipelineStageRule"("stageId", "type");

-- CreateIndex Deal
CREATE INDEX "Deal_pipelineId_idx" ON "Deal"("pipelineId");
CREATE INDEX "Deal_pipelineStageId_idx" ON "Deal"("pipelineStageId");

-- AddForeignKey
ALTER TABLE "Pipeline" ADD CONSTRAINT "Pipeline_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineStage" ADD CONSTRAINT "PipelineStage_pipelineId_fkey" FOREIGN KEY ("pipelineId") REFERENCES "Pipeline"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineStageRule" ADD CONSTRAINT "PipelineStageRule_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "PipelineStage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_pipelineId_fkey" FOREIGN KEY ("pipelineId") REFERENCES "Pipeline"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_pipelineStageId_fkey" FOREIGN KEY ("pipelineStageId") REFERENCES "PipelineStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

