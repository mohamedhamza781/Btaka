-- What the courier takes for a returned parcel (replaces the old driver fee).
ALTER TABLE "Order" ADD COLUMN "courierReturnFee" DECIMAL(12,2);
ALTER TABLE "Order" ADD COLUMN "courierReturnAt" TIMESTAMP(3);
