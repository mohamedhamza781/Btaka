-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "cancelRequest" TEXT;

-- AlterTable
ALTER TABLE "RefundRequest" ALTER COLUMN "amount" DROP NOT NULL;

-- CreateTable
CREATE TABLE "MerchantMessage" (
    "id" TEXT NOT NULL,
    "merchantId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MerchantMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MerchantMessage_merchantId_createdAt_idx" ON "MerchantMessage"("merchantId", "createdAt");

-- AddForeignKey
ALTER TABLE "MerchantMessage" ADD CONSTRAINT "MerchantMessage_merchantId_fkey" FOREIGN KEY ("merchantId") REFERENCES "Merchant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
