-- CreateIndex
CREATE INDEX "runs_finished_at_idx" ON "runs"("finished_at");

-- CreateIndex
CREATE INDEX "runs_repeat_of_idx" ON "runs"("repeat_of");
