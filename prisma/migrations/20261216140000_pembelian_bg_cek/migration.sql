-- AlterEnum
ALTER TYPE "PayMethod" ADD VALUE IF NOT EXISTS 'GIRO';

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "deliveryDate" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "clearedAt" TIMESTAMP(3),
ADD COLUMN     "clearedById" INTEGER;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_clearedById_fkey" FOREIGN KEY ("clearedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
