UPDATE "Contact" SET "status" = 'Lead' WHERE "status" IS NULL;
ALTER TABLE "Contact"
  ALTER COLUMN "status" SET DEFAULT 'Lead',
  ALTER COLUMN "status" SET NOT NULL;
