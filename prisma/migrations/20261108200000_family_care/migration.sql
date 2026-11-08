-- CreateTable
CREATE TABLE "CareInvite" (
    "code" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "share" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CareInvite_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "CareLink" (
    "id" TEXT NOT NULL,
    "userAId" TEXT NOT NULL,
    "userBId" TEXT NOT NULL,
    "aShares" BOOLEAN NOT NULL,
    "bShares" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CareLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CareCheer" (
    "id" TEXT NOT NULL,
    "linkId" TEXT NOT NULL,
    "fromUserId" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CareCheer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CareInvite_fromUserId_idx" ON "CareInvite"("fromUserId");

-- CreateIndex
CREATE INDEX "CareLink_userBId_idx" ON "CareLink"("userBId");

-- CreateIndex
CREATE UNIQUE INDEX "CareLink_userAId_userBId_key" ON "CareLink"("userAId", "userBId");

-- CreateIndex
CREATE INDEX "CareCheer_linkId_createdAt_idx" ON "CareCheer"("linkId", "createdAt");

-- CreateIndex
CREATE INDEX "CareCheer_fromUserId_createdAt_idx" ON "CareCheer"("fromUserId", "createdAt");

-- AddForeignKey
ALTER TABLE "CareInvite" ADD CONSTRAINT "CareInvite_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareLink" ADD CONSTRAINT "CareLink_userAId_fkey" FOREIGN KEY ("userAId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareLink" ADD CONSTRAINT "CareLink_userBId_fkey" FOREIGN KEY ("userBId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareCheer" ADD CONSTRAINT "CareCheer_linkId_fkey" FOREIGN KEY ("linkId") REFERENCES "CareLink"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CareCheer" ADD CONSTRAINT "CareCheer_fromUserId_fkey" FOREIGN KEY ("fromUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

