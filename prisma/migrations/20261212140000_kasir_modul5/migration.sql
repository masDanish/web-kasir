-- CreateEnum
CREATE TYPE "PayDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "TaxMode" AS ENUM ('NONE', 'EXCLUDE', 'INCLUDE');

-- AlterTable
ALTER TABLE "CashierShift" ADD COLUMN     "closingNote" TEXT,
ADD COLUMN     "expectedCash" DECIMAL(18,2);

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "clientKey" TEXT,
ADD COLUMN     "taxMode" "TaxMode" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "taxRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedById" INTEGER;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "direction" "PayDirection" NOT NULL DEFAULT 'IN',
ADD COLUMN     "shiftId" INTEGER,
ADD COLUMN     "tendered" DECIMAL(18,2);

-- CreateIndex
CREATE INDEX "CashierShift_branchId_userId_closedAt_idx" ON "CashierShift"("branchId", "userId", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Document_clientKey_key" ON "Document"("clientKey");

-- CreateIndex
CREATE INDEX "Document_shiftId_status_idx" ON "Document"("shiftId", "status");

-- CreateIndex
CREATE INDEX "Payment_shiftId_idx" ON "Payment"("shiftId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashierShift"("id") ON DELETE SET NULL ON UPDATE CASCADE;

