-- DropIndex
DROP INDEX "Document_type_date_idx";

-- AlterTable
ALTER TABLE "DocumentLine" ADD COLUMN     "netTotal" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Journal" ADD COLUMN     "isAdjustment" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Document_branchId_type_date_idx" ON "Document"("branchId", "type", "date");

-- CreateIndex
CREATE INDEX "Document_branchId_voidedAt_idx" ON "Document"("branchId", "voidedAt");

-- CreateIndex
CREATE INDEX "Payment_branchId_date_idx" ON "Payment"("branchId", "date");

-- CreateIndex
CREATE INDEX "SerialHistory_date_idx" ON "SerialHistory"("date");

-- CreateIndex
CREATE INDEX "StockMovement_warehouseId_date_idx" ON "StockMovement"("warehouseId", "date");

-- CreateIndex
CREATE INDEX "StockMovement_refType_refNo_idx" ON "StockMovement"("refType", "refNo");

