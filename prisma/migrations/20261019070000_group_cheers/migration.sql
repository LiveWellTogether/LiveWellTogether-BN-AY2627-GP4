-- AlterTable
ALTER TABLE "GroupMember" ADD COLUMN "shareStreak" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "GroupCheer" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GroupCheer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GroupCheer_groupId_createdAt_idx" ON "GroupCheer"("groupId", "createdAt");

-- CreateIndex
CREATE INDEX "GroupCheer_fromUserId_createdAt_idx" ON "GroupCheer"("fromUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "GroupCheer" ADD CONSTRAINT "GroupCheer_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GroupCheer" ADD CONSTRAINT "GroupCheer_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
