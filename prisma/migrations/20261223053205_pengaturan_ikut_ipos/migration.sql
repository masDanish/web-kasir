-- AlterTable
ALTER TABLE "Role" ADD COLUMN     "limits" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "fullName" TEXT,
ADD COLUMN     "loginGeneral" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shiftLogin" BOOLEAN NOT NULL DEFAULT false;
