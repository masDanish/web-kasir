-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "discountAccountId" INTEGER;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_discountAccountId_fkey" FOREIGN KEY ("discountAccountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
