-- AlterTable - Only add parentTaskId if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns 
        WHERE table_name = 'Task' AND column_name = 'parentTaskId'
    ) THEN
        ALTER TABLE "Task" ADD COLUMN "parentTaskId" TEXT;
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'TaskComment'
    ) THEN
        CREATE TABLE "TaskComment" (
            "id" TEXT NOT NULL,
            "taskId" TEXT NOT NULL,
            "authorId" TEXT NOT NULL,
            "content" TEXT NOT NULL,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" TIMESTAMP(3) NOT NULL,
            CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateTable - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.tables 
        WHERE table_name = 'TaskActivity'
    ) THEN
        CREATE TABLE "TaskActivity" (
            "id" TEXT NOT NULL,
            "taskId" TEXT NOT NULL,
            "actorId" TEXT,
            "type" TEXT NOT NULL,
            "oldValue" TEXT,
            "newValue" TEXT,
            "metadata" JSONB,
            "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
            CONSTRAINT "TaskActivity_pkey" PRIMARY KEY ("id")
        );
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'TaskComment' AND indexname = 'TaskComment_taskId_idx'
    ) THEN
        CREATE INDEX "TaskComment_taskId_idx" ON "TaskComment"("taskId");
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'TaskComment' AND indexname = 'TaskComment_authorId_idx'
    ) THEN
        CREATE INDEX "TaskComment_authorId_idx" ON "TaskComment"("authorId");
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'TaskComment' AND indexname = 'TaskComment_createdAt_idx'
    ) THEN
        CREATE INDEX "TaskComment_createdAt_idx" ON "TaskComment"("createdAt");
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'TaskActivity' AND indexname = 'TaskActivity_taskId_idx'
    ) THEN
        CREATE INDEX "TaskActivity_taskId_idx" ON "TaskActivity"("taskId");
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'TaskActivity' AND indexname = 'TaskActivity_actorId_idx'
    ) THEN
        CREATE INDEX "TaskActivity_actorId_idx" ON "TaskActivity"("actorId");
    END IF;
END $$;

-- CreateIndex - Only if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'TaskActivity' AND indexname = 'TaskActivity_createdAt_idx'
    ) THEN
        CREATE INDEX "TaskActivity_createdAt_idx" ON "TaskActivity"("createdAt");
    END IF;
END $$;

-- CreateIndex - Only create if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes 
        WHERE tablename = 'Task' AND indexname = 'Task_parentTaskId_idx'
    ) THEN
        CREATE INDEX "Task_parentTaskId_idx" ON "Task"("parentTaskId");
    END IF;
END $$;

-- AddForeignKey - Only add if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE table_name = 'Task' AND constraint_name = 'Task_parentTaskId_fkey'
    ) THEN
        ALTER TABLE "Task" ADD CONSTRAINT "Task_parentTaskId_fkey" FOREIGN KEY ("parentTaskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey - Only add if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE table_name = 'TaskComment' AND constraint_name = 'TaskComment_taskId_fkey'
    ) THEN
        ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey - Only add if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE table_name = 'TaskComment' AND constraint_name = 'TaskComment_authorId_fkey'
    ) THEN
        ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey - Only add if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE table_name = 'TaskActivity' AND constraint_name = 'TaskActivity_taskId_fkey'
    ) THEN
        ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

-- AddForeignKey - Only add if it doesn't already exist
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints 
        WHERE table_name = 'TaskActivity' AND constraint_name = 'TaskActivity_actorId_fkey'
    ) THEN
        ALTER TABLE "TaskActivity" ADD CONSTRAINT "TaskActivity_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
