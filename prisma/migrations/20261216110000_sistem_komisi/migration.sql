-- CreateEnum
CREATE TYPE "CommissionSystem" AS ENUM ('NONE', 'SALE_PRICE', 'INVOICE_TOTAL', 'ITEM');

-- AlterTable
ALTER TABLE "DocumentSales" ADD COLUMN     "commissionByAmount" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "commissionRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
ADD COLUMN     "commissionSystem" "CommissionSystem";

-- AlterTable
ALTER TABLE "Salesperson" ADD COLUMN     "commissionByAmount" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "commissionSystem" "CommissionSystem" NOT NULL DEFAULT 'NONE';

-- Sales lama: persen menjadi Total Faktur, nominal menjadi Perbarang Harga Jual; tanpa keduanya dulu hanya mendapat komisi item.
UPDATE "Salesperson" SET
  "commissionSystem" = (CASE
    WHEN "commissionRate" > 0 THEN 'INVOICE_TOTAL'
    WHEN "commissionAmount" > 0 THEN 'SALE_PRICE'
    WHEN EXISTS (SELECT 1 FROM "ItemUnit" WHERE "salesCommission" > 0) THEN 'ITEM'
    ELSE 'NONE' END)::"CommissionSystem",
  "commissionByAmount" = "commissionRate" = 0 AND "commissionAmount" > 0;
