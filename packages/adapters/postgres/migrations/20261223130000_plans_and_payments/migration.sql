-- CreateEnum
CREATE TYPE "payment_source" AS ENUM ('by-hand', 'razorpay');

-- AlterTable
ALTER TABLE "usage" ADD COLUMN     "test_runs" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "source" "payment_source" NOT NULL,
    "source_id" TEXT NOT NULL,
    "plan" TEXT NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "paid_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payments_workspace_id_paid_at_idx" ON "payments"("workspace_id", "paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_source_source_id_key" ON "payments"("source", "source_id");

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

