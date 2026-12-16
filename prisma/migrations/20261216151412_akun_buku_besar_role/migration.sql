-- AlterTable
ALTER TABLE "Role" ADD COLUMN     "ledgerAccounts" INTEGER[] DEFAULT ARRAY[]::INTEGER[];
