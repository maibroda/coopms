-- AlterTable
ALTER TABLE "DividendClaim" ADD COLUMN     "proofOfPaymentData" BYTEA,
ADD COLUMN     "proofOfPaymentFileName" TEXT,
ADD COLUMN     "proofOfPaymentMimeType" TEXT;
