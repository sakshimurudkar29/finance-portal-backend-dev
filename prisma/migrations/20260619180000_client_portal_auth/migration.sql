ALTER TABLE "Client"
ADD COLUMN "passwordHash" TEXT;

ALTER TABLE "Invoice"
ADD COLUMN "clientId" TEXT;

ALTER TABLE "FileUpload"
ADD COLUMN "clientId" TEXT;

CREATE UNIQUE INDEX "Client_organizationId_email_key"
ON "Client"("organizationId", "email");

CREATE INDEX "Project_clientId_idx"
ON "Project"("clientId");

CREATE INDEX "Invoice_clientId_idx"
ON "Invoice"("clientId");

CREATE INDEX "FileUpload_clientId_idx"
ON "FileUpload"("clientId");

ALTER TABLE "Project"
ADD CONSTRAINT "Project_clientId_fkey"
FOREIGN KEY ("clientId")
REFERENCES "Client"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "Invoice"
ADD CONSTRAINT "Invoice_clientId_fkey"
FOREIGN KEY ("clientId")
REFERENCES "Client"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;

ALTER TABLE "FileUpload"
ADD CONSTRAINT "FileUpload_clientId_fkey"
FOREIGN KEY ("clientId")
REFERENCES "Client"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;
