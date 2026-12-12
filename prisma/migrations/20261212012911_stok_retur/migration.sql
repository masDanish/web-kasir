-- AlterTable
ALTER TABLE "StockLayerUsage" ADD COLUMN     "sourceUsageId" INTEGER;

-- CreateIndex
CREATE INDEX "StockLayerUsage_movementId_idx" ON "StockLayerUsage"("movementId");

-- CreateIndex
CREATE INDEX "StockLayerUsage_layerId_idx" ON "StockLayerUsage"("layerId");

-- CreateIndex
CREATE INDEX "StockLayerUsage_sourceUsageId_idx" ON "StockLayerUsage"("sourceUsageId");
