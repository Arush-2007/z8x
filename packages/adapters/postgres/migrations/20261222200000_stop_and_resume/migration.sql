-- AlterEnum
ALTER TYPE "run_status" ADD VALUE 'kept';

-- AlterTable
ALTER TABLE "runs" ADD COLUMN     "first_version" INTEGER,
ADD COLUMN     "kept_because" TEXT;

-- AlterTable
ALTER TABLE "workflows" ADD COLUMN     "resumed_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "runs_workflow_id_finished_at_idx" ON "runs"("workflow_id", "finished_at");

