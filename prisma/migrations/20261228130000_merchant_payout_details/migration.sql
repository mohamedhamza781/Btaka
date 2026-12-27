-- Store settings: contact number and the accounts the store is paid on.
ALTER TABLE "Merchant" ADD COLUMN "phone" TEXT;
ALTER TABLE "Merchant" ADD COLUMN "bankName" TEXT;
ALTER TABLE "Merchant" ADD COLUMN "bankAccountNumber" TEXT;
ALTER TABLE "Merchant" ADD COLUMN "walletNumber" TEXT;
