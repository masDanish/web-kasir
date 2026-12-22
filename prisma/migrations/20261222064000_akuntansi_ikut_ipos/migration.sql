-- Paket akuntansi ikut iPOS: kelompok Pendapatan Lain dan Biaya Lain, keterangan per baris kas, dan kas yang diubah.
ALTER TYPE "AccountType" ADD VALUE IF NOT EXISTS 'OTHER_INCOME';
ALTER TYPE "AccountType" ADD VALUE IF NOT EXISTS 'OTHER_EXPENSE';

-- AlterTable
ALTER TABLE "CashTransaction" ADD COLUMN     "revisedFromId" INTEGER;

-- AlterTable
ALTER TABLE "CashTransactionLine" ADD COLUMN     "note" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "CashTransaction_revisedFromId_key" ON "CashTransaction"("revisedFromId");

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_revisedFromId_fkey" FOREIGN KEY ("revisedFromId") REFERENCES "CashTransaction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;