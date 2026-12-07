-- AlterTable
ALTER TABLE "OperationsConfig" ADD COLUMN     "blackoutEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "blackoutEnd" TEXT NOT NULL DEFAULT '08:00',
ADD COLUMN     "blackoutStart" TEXT NOT NULL DEFAULT '22:00';
