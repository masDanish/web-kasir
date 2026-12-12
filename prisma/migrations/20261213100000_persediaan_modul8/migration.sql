-- AlterTable
ALTER TABLE "StockDocument" ADD COLUMN     "clientKey" TEXT,
ADD COLUMN     "receivedAt" TIMESTAMP(3),
ADD COLUMN     "receivedById" INTEGER,
ADD COLUMN     "userId" INTEGER,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedById" INTEGER;

-- AlterTable
ALTER TABLE "StockDocumentLine" ADD COLUMN     "conversion" DECIMAL(18,4) NOT NULL DEFAULT 1,
ADD COLUMN     "countedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Warehouse" ADD COLUMN     "isTransit" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "StockDocument_clientKey_key" ON "StockDocument"("clientKey");

-- CreateIndex
CREATE INDEX "StockDocument_branchId_type_date_idx" ON "StockDocument"("branchId", "type", "date");

-- CreateIndex
CREATE INDEX "StockDocument_toWarehouseId_idx" ON "StockDocument"("toWarehouseId");

-- CreateIndex
CREATE INDEX "StockDocumentLine_stockDocumentId_idx" ON "StockDocumentLine"("stockDocumentId");

-- AddForeignKey
ALTER TABLE "StockDocument" ADD CONSTRAINT "StockDocument_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocument" ADD CONSTRAINT "StockDocument_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocument" ADD CONSTRAINT "StockDocument_receivedById_fkey" FOREIGN KEY ("receivedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Baris saldo awal lama: salin konversi satuan yang berlaku sekarang
UPDATE "StockDocumentLine" l SET "conversion" = u."conversion" FROM "ItemUnit" u WHERE u."id" = l."itemUnitId";
