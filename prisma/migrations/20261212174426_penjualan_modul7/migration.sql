-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "creditApprovedById" INTEGER;

-- AlterTable
ALTER TABLE "DocumentLine" ADD COLUMN     "priceManual" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Document_customerId_idx" ON "Document"("customerId");

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_creditApprovedById_fkey" FOREIGN KEY ("creditApprovedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
