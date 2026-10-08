CREATE TABLE IF NOT EXISTS "OtpToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'PASSWORD_RESET',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OtpToken_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "OtpToken_userId_type_idx" ON "OtpToken"("userId", "type");

-- Only add foreign key if it doesn't already exist (in PostgreSQL, we can try to add it, but it might fail if it exists. Let's just try)
ALTER TABLE "OtpToken" DROP CONSTRAINT IF EXISTS "OtpToken_userId_fkey";
ALTER TABLE "OtpToken" ADD CONSTRAINT "OtpToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
