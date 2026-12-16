ALTER TABLE "Order" ADD COLUMN "batchId" TEXT;
CREATE INDEX "Order_batchId_idx" ON "Order"("batchId");
