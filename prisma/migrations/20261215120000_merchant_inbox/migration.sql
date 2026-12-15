-- AlterTable
ALTER TABLE "MerchantMessage" ADD COLUMN     "attachment" TEXT,
ADD COLUMN     "sender" TEXT NOT NULL DEFAULT 'MERCHANT';
