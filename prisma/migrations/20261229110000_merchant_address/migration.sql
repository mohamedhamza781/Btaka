-- The store's own address, used as the pickup point of every new order.
ALTER TABLE "Merchant" ADD COLUMN "addressArea" TEXT;
ALTER TABLE "Merchant" ADD COLUMN "addressDetails" TEXT;
