-- AlterEnum
ALTER TYPE "NotificationCategory" ADD VALUE 'DIVIDEND_CLAIM_CANCELLED';

-- AlterTable
ALTER TABLE "DividendClaim" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "cancelledById" TEXT,
ADD COLUMN     "cancelledByName" TEXT;
