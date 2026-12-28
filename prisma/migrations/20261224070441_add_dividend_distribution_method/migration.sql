-- CreateEnum
CREATE TYPE "DividendDistributionMethod" AS ENUM ('CLAIM_BASED', 'AUTOMATIC_BANK');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DividendClaimStatus" ADD VALUE 'EXPIRED_UNCLAIMED';
ALTER TYPE "DividendClaimStatus" ADD VALUE 'MISSING_BANK_DETAILS';

-- AlterTable
ALTER TABLE "CooperativeSettings" ADD COLUMN     "dividendDistributionMethod" "DividendDistributionMethod" NOT NULL DEFAULT 'CLAIM_BASED';

-- AlterTable
ALTER TABLE "DividendClaim" ALTER COLUMN "claimDeadline" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SurplusDeclaration" ADD COLUMN     "distributionMethod" "DividendDistributionMethod" NOT NULL DEFAULT 'CLAIM_BASED';
