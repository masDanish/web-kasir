-- CreateEnum
CREATE TYPE "CustomerDiscountType" AS ENUM ('GROUP_LINE', 'GROUP_INVOICE', 'ITEM_LIST');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "discountType" "CustomerDiscountType" NOT NULL DEFAULT 'GROUP_LINE';

-- AlterTable
ALTER TABLE "Item" ADD COLUMN     "noPoints" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "PointMovement" ADD COLUMN     "expiresAt" TIMESTAMP(3);

-- Pelanggan lama yang grupnya hanya punya potongan per item tetap mendapat potongan itu.
UPDATE "Customer" c SET "discountType" = 'ITEM_LIST'
FROM "CustomerGroup" g
WHERE g."id" = c."groupId" AND COALESCE(g."discount", '') IN ('', '0')
  AND EXISTS (SELECT 1 FROM "GroupDiscount" d WHERE d."groupId" = g."id");
