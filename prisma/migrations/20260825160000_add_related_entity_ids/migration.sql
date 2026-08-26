-- AlterTable
ALTER TABLE "CustomerTimelineEvent" ADD COLUMN "relatedEntityIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
