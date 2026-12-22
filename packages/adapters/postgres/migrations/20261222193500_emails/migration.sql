-- AlterTable
ALTER TABLE "checks" ADD COLUMN     "told_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "members" ADD COLUMN     "failure_emails" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "runs" ADD COLUMN     "told_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "triggers" ADD COLUMN     "loop_stopped_at" TIMESTAMPTZ(3),
ADD COLUMN     "loop_told_at" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "workflows" ADD COLUMN     "pause_told_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "emails" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID,
    "to_address" TEXT NOT NULL,
    "about" TEXT,
    "subject" TEXT NOT NULL,
    "text" TEXT,
    "html" TEXT,
    "next_try_at" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "send_before" TIMESTAMPTZ(3),
    "tries" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "emails_next_try_at_idx" ON "emails"("next_try_at");

-- CreateIndex
CREATE INDEX "emails_about_created_at_idx" ON "emails"("about", "created_at");

-- CreateIndex
CREATE INDEX "emails_to_address_created_at_idx" ON "emails"("to_address", "created_at");

-- CreateIndex
CREATE INDEX "emails_workspace_id_idx" ON "emails"("workspace_id");

-- CreateIndex
CREATE INDEX "runs_status_told_at_idx" ON "runs"("status", "told_at");

-- AddForeignKey
ALTER TABLE "emails" ADD CONSTRAINT "emails_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What happened before there were emails is not told now.
UPDATE "runs" SET "told_at" = now()
WHERE "status" IN ('failed', 'done_with_errors', 'paused');
UPDATE "workflows" SET "pause_told_at" = "paused_at" WHERE "paused_at" IS NOT NULL;
