-- CreateEnum
CREATE TYPE "PayoutParty" AS ENUM ('COURIER', 'MERCHANT');

-- CreateTable
CREATE TABLE "Payout" (
    "id" TEXT NOT NULL,
    "partyType" "PayoutParty" NOT NULL,
    "partyId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "recordedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Payout_partyType_partyId_createdAt_idx" ON "Payout"("partyType", "partyId", "createdAt");
