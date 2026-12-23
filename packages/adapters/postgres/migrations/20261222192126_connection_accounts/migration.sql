-- AlterTable
ALTER TABLE "connections" ADD COLUMN     "account_id" TEXT,
ADD COLUMN     "account_name" TEXT,
ADD COLUMN     "refused_at" TIMESTAMPTZ(3),
ADD COLUMN     "scopes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE UNIQUE INDEX "connections_workspace_id_app_account_id_key" ON "connections"("workspace_id", "app", "account_id");

