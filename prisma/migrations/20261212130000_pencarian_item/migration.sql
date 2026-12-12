-- Ekstensi trigram untuk pencarian "mengandung kata"
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateIndex
CREATE INDEX "Item_code_trgm_idx" ON "Item" USING GIN ("code" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "Item_name_trgm_idx" ON "Item" USING GIN ("name" gin_trgm_ops);

-- CreateIndex
CREATE INDEX "ItemUnit_barcode_trgm_idx" ON "ItemUnit" USING GIN ("barcode" gin_trgm_ops);

