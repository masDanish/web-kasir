-- CreateTable
CREATE TABLE "StockCover" (
    "id" SERIAL NOT NULL,
    "usageId" INTEGER NOT NULL,
    "layerId" INTEGER NOT NULL,
    "qty" DECIMAL(18,4) NOT NULL,

    CONSTRAINT "StockCover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "StockCover_usageId_idx" ON "StockCover"("usageId");

-- CreateIndex
CREATE INDEX "StockCover_layerId_idx" ON "StockCover"("layerId");

-- AddForeignKey
ALTER TABLE "StockCover" ADD CONSTRAINT "StockCover_usageId_fkey" FOREIGN KEY ("usageId") REFERENCES "StockLayerUsage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCover" ADD CONSTRAINT "StockCover_layerId_fkey" FOREIGN KEY ("layerId") REFERENCES "StockLayer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
