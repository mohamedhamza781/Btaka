-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING_REVIEW', 'CONFIRMED', 'REJECTED');

-- AlterTable: rows created before manual review count as confirmed, new rows start pending.
ALTER TABLE "PaymentTransaction" ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedBy" TEXT,
ADD COLUMN     "status" "PaymentStatus" NOT NULL DEFAULT 'CONFIRMED';

ALTER TABLE "PaymentTransaction" ALTER COLUMN "status" SET DEFAULT 'PENDING_REVIEW';

-- AlterTable
ALTER TABLE "ServiceZone" ADD COLUMN     "deliveryFee" DOUBLE PRECISION;
