-- AlterTable
ALTER TABLE "OperationsConfig" ADD COLUMN     "bankAccountNumber" TEXT NOT NULL DEFAULT 'PS92PALS04581234567890',
ADD COLUMN     "bankName" TEXT NOT NULL DEFAULT 'بنك فلسطين — حساب جاري',
ADD COLUMN     "bankTransferEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "driverCommissionPct" DOUBLE PRECISION NOT NULL DEFAULT 75,
ADD COLUMN     "eWalletEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "paymentBeneficiary" TEXT NOT NULL DEFAULT 'شركة بتكه لتوصيل الطرود',
ADD COLUMN     "paymentNoteAr" TEXT NOT NULL DEFAULT 'يرجى التحويل وإرفاق رقم التتبع في ملاحظات الحوالة عند الدفع',
ADD COLUMN     "walletName" TEXT NOT NULL DEFAULT 'محفظة PalPay الإلكترونية',
ADD COLUMN     "walletNumber" TEXT NOT NULL DEFAULT '0599-800-900';
