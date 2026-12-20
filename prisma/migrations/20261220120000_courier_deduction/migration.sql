-- CreateTable
CREATE TABLE "CourierDeduction" (
    "id" TEXT NOT NULL,
    "courierId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidedBy" TEXT,

    CONSTRAINT "CourierDeduction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CourierDeduction_courierId_createdAt_idx" ON "CourierDeduction"("courierId", "createdAt");

-- CreateIndex
CREATE INDEX "CourierDeduction_orderId_idx" ON "CourierDeduction"("orderId");

-- AddForeignKey
ALTER TABLE "CourierDeduction" ADD CONSTRAINT "CourierDeduction_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CourierDeduction" ADD CONSTRAINT "CourierDeduction_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
