-- AlterTable
ALTER TABLE "approvals" ADD COLUMN     "told_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "remembered_items" ADD COLUMN     "run_id" UUID;

-- AlterTable
ALTER TABLE "run_steps" ADD COLUMN     "waited_for" TEXT;

-- AlterTable
ALTER TABLE "runs" ADD COLUMN     "repeat_of" UUID;

-- CreateIndex
CREATE INDEX "approvals_told_at_idx" ON "approvals"("told_at");

