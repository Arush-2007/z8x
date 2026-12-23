-- CreateTable
CREATE TABLE "sign_in_tries" (
    "address" TEXT NOT NULL,
    "tries" INTEGER NOT NULL DEFAULT 1,
    "since" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sign_in_tries_pkey" PRIMARY KEY ("address")
);

-- CreateIndex
CREATE INDEX "sign_in_tries_since_idx" ON "sign_in_tries"("since");
