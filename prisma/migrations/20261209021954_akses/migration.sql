/*
  Warnings:

  - You are about to drop the column `format` on the `NumberSequence` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "NumberSequence" DROP COLUMN "format";

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "failedLogins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedUntil" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" INTEGER NOT NULL,
    "branchId" INTEGER,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberFormat" (
    "branchId" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "pattern" TEXT NOT NULL,
    "digits" INTEGER NOT NULL DEFAULT 4,
    "reset" TEXT NOT NULL DEFAULT 'MONTHLY',

    CONSTRAINT "NumberFormat_pkey" PRIMARY KEY ("branchId","code")
);

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumberFormat" ADD CONSTRAINT "NumberFormat_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
