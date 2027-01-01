-- CreateTable
CREATE TABLE "asked_tables" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "node_type" TEXT NOT NULL,
    "node_version" INTEGER NOT NULL,
    "file" TEXT NOT NULL,
    "tab" TEXT,
    "taken_at" TIMESTAMPTZ(3),
    "answer" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asked_tables_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "asked_tables_workspace_id_idx" ON "asked_tables"("workspace_id");

-- AddForeignKey
ALTER TABLE "asked_tables" ADD CONSTRAINT "asked_tables_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asked_tables" ADD CONSTRAINT "asked_tables_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

