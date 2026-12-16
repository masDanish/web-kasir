-- CreateEnum
CREATE TYPE "TaxDocument" AS ENUM ('TIN', 'NATIONAL_ID', 'PASSPORT', 'OTHER_ID');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "nitku" TEXT,
ADD COLUMN     "otherDocNo" TEXT,
ADD COLUMN     "passportNo" TEXT,
ADD COLUMN     "taxAddress" TEXT,
ADD COLUMN     "taxCountry" TEXT NOT NULL DEFAULT 'IDN',
ADD COLUMN     "taxDocument" "TaxDocument" NOT NULL DEFAULT 'TIN',
ADD COLUMN     "taxName" TEXT;

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "taxCode" TEXT,
ADD COLUMN     "taxInvoiceNo" TEXT;
