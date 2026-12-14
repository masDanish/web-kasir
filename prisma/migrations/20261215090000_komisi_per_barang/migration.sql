-- AlterTable
ALTER TABLE "DocumentLine" ADD COLUMN     "salesCommission" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "DocumentSales" ADD COLUMN     "commissionAmount" DECIMAL(18,2) NOT NULL DEFAULT 0;
