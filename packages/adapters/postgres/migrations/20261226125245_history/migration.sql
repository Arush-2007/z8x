-- AlterTable
ALTER TABLE "runs" ADD COLUMN     "history_status" "run_status",
ADD COLUMN     "moved_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "run_lines" (
    "run_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "run_status" NOT NULL,
    "start_node" TEXT NOT NULL,
    "parent_run_id" UUID,
    "split_item" INTEGER,
    "active_ms" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "run_lines_pkey" PRIMARY KEY ("run_id")
);

-- CreateTable
CREATE TABLE "action_lines" (
    "workspace_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "run_id" UUID NOT NULL,
    "node_id" TEXT NOT NULL,
    "place" INTEGER NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "step_status" NOT NULL,
    "way" TEXT,
    "items" INTEGER NOT NULL,
    "arrived" INTEGER,
    "kept" JSONB,
    "error" TEXT,
    "started_at" TIMESTAMPTZ(3),
    "finished_at" TIMESTAMPTZ(3) NOT NULL,
    "waited_for" TEXT,

    CONSTRAINT "action_lines_pkey" PRIMARY KEY ("run_id","node_id","place")
);

-- CreateTable
CREATE TABLE "run_counts" (
    "workflow_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "runs" INTEGER NOT NULL,

    CONSTRAINT "run_counts_pkey" PRIMARY KEY ("workflow_id")
);

-- CreateIndex
CREATE INDEX "run_lines_workflow_id_created_at_idx" ON "run_lines"("workflow_id", "created_at");

-- CreateIndex
CREATE INDEX "run_lines_parent_run_id_idx" ON "run_lines"("parent_run_id");

-- CreateIndex
CREATE INDEX "run_lines_finished_at_idx" ON "run_lines"("finished_at");

-- CreateIndex
CREATE UNIQUE INDEX "run_lines_workflow_id_number_key" ON "run_lines"("workflow_id", "number");

-- CreateIndex
CREATE INDEX "action_lines_workflow_id_node_id_finished_at_idx" ON "action_lines"("workflow_id", "node_id", "finished_at");

-- AddForeignKey
ALTER TABLE "run_lines" ADD CONSTRAINT "run_lines_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "action_lines" ADD CONSTRAINT "action_lines_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "run_lines"("run_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "run_counts" ADD CONSTRAINT "run_counts_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The runs whose history is due, oldest first. An event that is kept while a
-- workflow is paused gets no line until it runs. Prisma cannot describe an index
-- of some rows, so it is only here.
CREATE INDEX "runs_history_due_idx" ON "runs"("created_at", "split_item", "id")
  WHERE "status" <> 'kept' AND "history_status" IS DISTINCT FROM "status";
