-- AlterTable
ALTER TABLE "DividendClaim" ADD COLUMN     "bankVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "bankVerifiedById" TEXT,
ADD COLUMN     "bankVerifiedByName" TEXT;
