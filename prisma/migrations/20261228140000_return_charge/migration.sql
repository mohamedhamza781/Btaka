-- What an unpaid store is asked to pay for a returned parcel.
ALTER TABLE "Order" ADD COLUMN "returnCharge" DECIMAL(12,2);
ALTER TABLE "Order" ADD COLUMN "returnChargeAt" TIMESTAMP(3);
