-- CreateEnum
CREATE TYPE "SettlementMode" AS ENUM ('DELIVERY_ONLY', 'PARCEL_AND_DELIVERY');

-- AlterTable
ALTER TABLE "MerchantAgreement" ADD COLUMN "settlementMode" "SettlementMode" NOT NULL DEFAULT 'DELIVERY_ONLY';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN "parcelValue" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "returnStage" TEXT;
ALTER TABLE "Order" ADD COLUMN "returnNote" TEXT;
ALTER TABLE "Order" ADD COLUMN "returnUpdatedAt" TIMESTAMP(3);
ALTER TABLE "Order" ADD COLUMN "manualCreated" BOOLEAN NOT NULL DEFAULT false;
