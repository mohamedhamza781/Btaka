-- AlterTable
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "sortingHub" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "SortingHub" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "governorate" "GazaGovernorate" NOT NULL DEFAULT 'GAZA',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SortingHub_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "SortingHub_name_key" ON "SortingHub"("name");
