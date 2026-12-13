-- CreateEnum
CREATE TYPE "SerialStatus" AS ENUM ('IN_STOCK', 'SOLD', 'RETURNED', 'OUT', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PointType" AS ENUM ('EARN', 'PAY', 'REWARD', 'ADJUST');

-- CreateEnum
CREATE TYPE "LabelPaper" AS ENUM ('ROLL', 'SHEET');

-- AlterEnum
ALTER TYPE "StockDocType" ADD VALUE 'POINT_REDEEM';

-- AlterTable
ALTER TABLE "ItemSerial" ADD COLUMN     "status" "SerialStatus" NOT NULL DEFAULT 'IN_STOCK';

-- AlterTable
ALTER TABLE "PointMovement" ADD COLUMN     "branchId" INTEGER NOT NULL,
ADD COLUMN     "clientKey" TEXT,
ADD COLUMN     "documentId" INTEGER,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "reversesId" INTEGER,
ADD COLUMN     "stockDocumentId" INTEGER,
ADD COLUMN     "type" "PointType" NOT NULL,
ADD COLUMN     "userId" INTEGER NOT NULL;

-- AlterTable
ALTER TABLE "SerialHistory" ADD COLUMN     "refType" TEXT NOT NULL,
ADD COLUMN     "status" "SerialStatus" NOT NULL,
ADD COLUMN     "warehouseId" INTEGER;

-- AlterTable
ALTER TABLE "StockDocument" ADD COLUMN     "customerId" INTEGER;

-- CreateTable
CREATE TABLE "PointReward" (
    "id" SERIAL NOT NULL,
    "itemUnitId" INTEGER NOT NULL,
    "points" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "PointReward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LabelTemplate" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "paper" "LabelPaper" NOT NULL,
    "widthMm" DECIMAL(6,2) NOT NULL,
    "heightMm" DECIMAL(6,2) NOT NULL,
    "columns" INTEGER NOT NULL DEFAULT 1,
    "rows" INTEGER NOT NULL DEFAULT 1,
    "pageWidthMm" DECIMAL(6,2) NOT NULL,
    "pageHeightMm" DECIMAL(6,2) NOT NULL,
    "marginTopMm" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "marginLeftMm" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "gapXMm" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "gapYMm" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "elements" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LabelTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PointReward_itemUnitId_key" ON "PointReward"("itemUnitId");

-- CreateIndex
CREATE UNIQUE INDEX "LabelTemplate_name_key" ON "LabelTemplate"("name");

-- CreateIndex
CREATE INDEX "ItemSerial_warehouseId_itemId_idx" ON "ItemSerial"("warehouseId", "itemId");

-- CreateIndex
CREATE INDEX "ItemSerial_serialNo_idx" ON "ItemSerial"("serialNo");

-- CreateIndex
CREATE UNIQUE INDEX "PointMovement_clientKey_key" ON "PointMovement"("clientKey");

-- CreateIndex
CREATE UNIQUE INDEX "PointMovement_reversesId_key" ON "PointMovement"("reversesId");

-- CreateIndex
CREATE INDEX "PointMovement_customerId_id_idx" ON "PointMovement"("customerId", "id");

-- CreateIndex
CREATE INDEX "PointMovement_documentId_idx" ON "PointMovement"("documentId");

-- CreateIndex
CREATE INDEX "PointMovement_stockDocumentId_idx" ON "PointMovement"("stockDocumentId");

-- CreateIndex
CREATE INDEX "SerialHistory_serialId_idx" ON "SerialHistory"("serialId");

-- CreateIndex
CREATE INDEX "SerialHistory_refType_refNo_idx" ON "SerialHistory"("refType", "refNo");

-- AddForeignKey
ALTER TABLE "SerialHistory" ADD CONSTRAINT "SerialHistory_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointMovement" ADD CONSTRAINT "PointMovement_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointMovement" ADD CONSTRAINT "PointMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointMovement" ADD CONSTRAINT "PointMovement_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointMovement" ADD CONSTRAINT "PointMovement_stockDocumentId_fkey" FOREIGN KEY ("stockDocumentId") REFERENCES "StockDocument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointMovement" ADD CONSTRAINT "PointMovement_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "PointMovement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PointReward" ADD CONSTRAINT "PointReward_itemUnitId_fkey" FOREIGN KEY ("itemUnitId") REFERENCES "ItemUnit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockDocument" ADD CONSTRAINT "StockDocument_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Serial yang ada di stok wajib punya gudang, yang sudah keluar wajib tidak punya
ALTER TABLE "ItemSerial" ADD CONSTRAINT "ItemSerial_status_gudang_check" CHECK (("status" = 'IN_STOCK') = ("warehouseId" IS NOT NULL));
ALTER TABLE "SerialHistory" ADD CONSTRAINT "SerialHistory_status_gudang_check" CHECK (("status" = 'IN_STOCK') = ("warehouseId" IS NOT NULL));
ALTER TABLE "PointReward" ADD CONSTRAINT "PointReward_points_check" CHECK ("points" > 0);
ALTER TABLE "PointMovement" ADD CONSTRAINT "PointMovement_points_check" CHECK ("points" <> 0);
