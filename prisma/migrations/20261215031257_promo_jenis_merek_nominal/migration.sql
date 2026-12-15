-- AlterTable
ALTER TABLE "DocumentLine" ADD COLUMN     "discountPerUnit" DECIMAL(18,2);

-- AlterTable
ALTER TABLE "PromoItem" ADD COLUMN     "brandId" INTEGER,
ADD COLUMN     "categoryId" INTEGER,
ADD COLUMN     "discountAmount" DECIMAL(18,2),
ALTER COLUMN "itemId" DROP NOT NULL,
ALTER COLUMN "discount" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "PromoItem_promoId_idx" ON "PromoItem"("promoId");

-- CreateIndex
CREATE INDEX "PromoItem_categoryId_idx" ON "PromoItem"("categoryId");

-- CreateIndex
CREATE INDEX "PromoItem_brandId_idx" ON "PromoItem"("brandId");

-- AddForeignKey
ALTER TABLE "PromoItem" ADD CONSTRAINT "PromoItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoItem" ADD CONSTRAINT "PromoItem_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Sasaran baris promo: tepat satu dari item, jenis, atau merek. Satuan khusus hanya untuk promo per item.
ALTER TABLE "PromoItem" ADD CONSTRAINT "PromoItem_target_check" CHECK (
  num_nonnulls("itemId", "categoryId", "brandId") = 1 AND ("itemUnitId" IS NULL OR "itemId" IS NOT NULL)
);

-- Potongan: tepat satu dari diskon persen bertingkat atau nominal Rp per satuan (lebih dari 0).
ALTER TABLE "PromoItem" ADD CONSTRAINT "PromoItem_discount_check" CHECK (
  num_nonnulls("discount", "discountAmount") = 1 AND ("discountAmount" IS NULL OR "discountAmount" > 0)
);

-- Potongan nominal per satuan di baris dokumen tidak pernah negatif.
ALTER TABLE "DocumentLine" ADD CONSTRAINT "DocumentLine_discountPerUnit_check" CHECK (
  "discountPerUnit" IS NULL OR "discountPerUnit" >= 0
);
