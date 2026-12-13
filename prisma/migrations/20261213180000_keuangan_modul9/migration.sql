-- AlterTable
ALTER TABLE "CashTransaction" ADD COLUMN     "clientKey" TEXT,
ADD COLUMN     "status" "DocStatus" NOT NULL DEFAULT 'POSTED',
ADD COLUMN     "userId" INTEGER NOT NULL,
ADD COLUMN     "voidReason" TEXT,
ADD COLUMN     "voidedAt" TIMESTAMP(3),
ADD COLUMN     "voidedById" INTEGER;

-- AlterTable
ALTER TABLE "ClosedPeriod" ADD COLUMN     "closedById" INTEGER;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "externalNo" TEXT;

-- AlterTable
ALTER TABLE "Journal" ADD COLUMN     "clientKey" TEXT,
ADD COLUMN     "userId" INTEGER;

-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "clientKey" TEXT,
ADD COLUMN     "note" TEXT,
ADD COLUMN     "reversesId" INTEGER;

-- AlterTable
ALTER TABLE "PaymentAllocation" ADD COLUMN     "discount" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE UNIQUE INDEX "CashTransaction_clientKey_key" ON "CashTransaction"("clientKey");

-- CreateIndex
CREATE INDEX "CashTransaction_branchId_type_date_idx" ON "CashTransaction"("branchId", "type", "date");

-- CreateIndex
CREATE INDEX "CashTransactionLine_cashTransactionId_idx" ON "CashTransactionLine"("cashTransactionId");

-- CreateIndex
CREATE UNIQUE INDEX "Journal_clientKey_key" ON "Journal"("clientKey");

-- CreateIndex
CREATE INDEX "Journal_branchId_date_idx" ON "Journal"("branchId", "date");

-- CreateIndex
CREATE INDEX "JournalLine_accountId_idx" ON "JournalLine"("accountId");

-- CreateIndex
CREATE INDEX "JournalLine_journalId_idx" ON "JournalLine"("journalId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_clientKey_key" ON "Payment"("clientKey");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_reversesId_key" ON "Payment"("reversesId");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_voidedById_fkey" FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Journal" ADD CONSTRAINT "Journal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClosedPeriod" ADD CONSTRAINT "ClosedPeriod_closedById_fkey" FOREIGN KEY ("closedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

