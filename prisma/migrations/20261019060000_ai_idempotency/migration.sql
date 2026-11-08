-- AlterTable
ALTER TABLE "AiReport" ADD COLUMN "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "AiReport_userId_idempotencyKey_key" ON "AiReport"("userId", "idempotencyKey");
