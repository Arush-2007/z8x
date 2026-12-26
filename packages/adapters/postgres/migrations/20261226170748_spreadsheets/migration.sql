-- CreateTable
CREATE TABLE "spreadsheets" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "workflow_id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "claim_expires_at" TIMESTAMPTZ(3),
    "made_at" TIMESTAMPTZ(3),
    "problem" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "spreadsheets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "spreadsheet_parts" (
    "workspace_id" UUID NOT NULL,
    "spreadsheet_id" UUID NOT NULL,
    "place" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,

    CONSTRAINT "spreadsheet_parts_pkey" PRIMARY KEY ("spreadsheet_id","place")
);

-- CreateIndex
CREATE INDEX "spreadsheets_workspace_id_idx" ON "spreadsheets"("workspace_id");

-- CreateIndex
CREATE INDEX "spreadsheets_workflow_id_month_idx" ON "spreadsheets"("workflow_id", "month");

-- CreateIndex
CREATE INDEX "run_lines_workspace_id_finished_at_idx" ON "run_lines"("workspace_id", "finished_at");

-- AddForeignKey
ALTER TABLE "spreadsheets" ADD CONSTRAINT "spreadsheets_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spreadsheets" ADD CONSTRAINT "spreadsheets_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "spreadsheet_parts" ADD CONSTRAINT "spreadsheet_parts_spreadsheet_id_fkey" FOREIGN KEY ("spreadsheet_id") REFERENCES "spreadsheets"("id") ON DELETE CASCADE ON UPDATE CASCADE;
