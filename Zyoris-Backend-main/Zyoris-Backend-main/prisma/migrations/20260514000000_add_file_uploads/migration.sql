CREATE TYPE "FileUploadStatus" AS ENUM ('PROCESSING', 'DONE', 'FAILED');
CREATE TYPE "FileDetectedType" AS ENUM ('analytics', 'leads', 'mixed', 'unknown');

CREATE TABLE "FileUpload" (
  "id"             TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "uploadedById"   TEXT NOT NULL,
  "fileName"       TEXT NOT NULL,
  "fileType"       TEXT NOT NULL,
  "fileSize"       INTEGER NOT NULL,
  "s3Key"          TEXT NOT NULL,
  "s3Url"          TEXT NOT NULL,
  "detectedType"   "FileDetectedType" NOT NULL DEFAULT 'unknown',
  "status"         "FileUploadStatus" NOT NULL DEFAULT 'PROCESSING',
  "rowsTotal"      INTEGER NOT NULL DEFAULT 0,
  "leadsCreated"   INTEGER NOT NULL DEFAULT 0,
  "rowsIngested"   INTEGER NOT NULL DEFAULT 0,
  "errorMessage"   TEXT,
  "processedAt"    TIMESTAMP(3),
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "FileUpload_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "FileUpload_organizationId_idx" ON "FileUpload"("organizationId");
CREATE INDEX "FileUpload_uploadedById_idx"   ON "FileUpload"("uploadedById");
CREATE INDEX "FileUpload_createdAt_idx"      ON "FileUpload"("createdAt");
CREATE INDEX "FileUpload_status_idx"         ON "FileUpload"("status");

ALTER TABLE "FileUpload"
  ADD CONSTRAINT "FileUpload_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "FileUpload"
  ADD CONSTRAINT "FileUpload_uploadedById_fkey"
  FOREIGN KEY ("uploadedById") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
