-- Where a returned parcel's refund is sent (typed by the customer) and the transfer notice finance uploads.
ALTER TABLE "RefundRequest" ADD COLUMN "payoutTo" TEXT;
ALTER TABLE "RefundRequest" ADD COLUMN "transferReceiptUrl" TEXT;
ALTER TABLE "RefundRequest" ADD COLUMN "transferredAt" TIMESTAMP(3);
