-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "coordinatorId" INTEGER,
ADD COLUMN     "maxDebtDays" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Warehouse" ADD COLUMN     "fax" TEXT;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_coordinatorId_fkey" FOREIGN KEY ("coordinatorId") REFERENCES "Salesperson"("id") ON DELETE SET NULL ON UPDATE CASCADE;
