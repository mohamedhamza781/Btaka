-- CreateTable
CREATE TABLE "SortingLegFee" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "courierId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SortingLegFee_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SortingLegFee_orderId_key" ON "SortingLegFee"("orderId");

-- CreateIndex
CREATE INDEX "SortingLegFee_courierId_idx" ON "SortingLegFee"("courierId");

-- AddForeignKey
ALTER TABLE "SortingLegFee" ADD CONSTRAINT "SortingLegFee_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SortingLegFee" ADD CONSTRAINT "SortingLegFee_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
