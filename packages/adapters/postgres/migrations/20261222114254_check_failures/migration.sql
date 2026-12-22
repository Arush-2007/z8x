-- AlterTable
ALTER TABLE "checks" ADD COLUMN     "error" JSONB,
ADD COLUMN     "failures" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "looked_at" TIMESTAMPTZ(3);
