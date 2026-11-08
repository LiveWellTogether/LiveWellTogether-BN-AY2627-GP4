-- AlterTable
ALTER TABLE "AiReport" ADD COLUMN "inputHash" TEXT;

-- CreateIndex
CREATE INDEX "AiReport_userId_inputHash_idx" ON "AiReport"("userId", "inputHash");
