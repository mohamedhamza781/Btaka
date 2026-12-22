-- CreateEnum
CREATE TYPE "MerchantApproval" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable: existing stores stay approved; self-registered stores start as PENDING.
ALTER TABLE "Merchant" ADD COLUMN "approvalStatus" "MerchantApproval" NOT NULL DEFAULT 'APPROVED';
