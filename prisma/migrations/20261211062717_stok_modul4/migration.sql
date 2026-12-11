/*
  Warnings:

  - You are about to alter the column `cost` on the `StockMovement` table. The data in that column could be lost. The data in that column will be cast from `Decimal(18,2)` to `Decimal(18,6)`.
  - A unique constraint covering the columns `[reversesId]` on the table `Journal` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[refType,refNo]` on the table `Journal` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "Journal" ADD COLUMN     "reversesId" INTEGER;

-- AlterTable
ALTER TABLE "StockLayerUsage" ADD COLUMN     "coveredCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "coveredQty" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "docLineId" INTEGER,
ADD COLUMN     "stockLineId" INTEGER,
ADD COLUMN     "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
ALTER COLUMN "cost" SET DATA TYPE DECIMAL(18,6);

-- CreateTable
CREATE TABLE "StockPosting" (
    "refType" TEXT NOT NULL,
    "refNo" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),

    CONSTRAINT "StockPosting_pkey" PRIMARY KEY ("refType","refNo")
);

-- CreateIndex
CREATE UNIQUE INDEX "Journal_reversesId_key" ON "Journal"("reversesId");

-- CreateIndex
CREATE UNIQUE INDEX "Journal_refType_refNo_key" ON "Journal"("refType", "refNo");

-- AddForeignKey
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "Journal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
