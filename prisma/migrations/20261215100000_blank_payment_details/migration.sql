-- Payment details are entered by the owner; the sample values are removed.
ALTER TABLE "OperationsConfig" ALTER COLUMN "paymentBeneficiary" SET DEFAULT '';
ALTER TABLE "OperationsConfig" ALTER COLUMN "bankName" SET DEFAULT '';
ALTER TABLE "OperationsConfig" ALTER COLUMN "bankAccountNumber" SET DEFAULT '';
ALTER TABLE "OperationsConfig" ALTER COLUMN "walletName" SET DEFAULT '';
ALTER TABLE "OperationsConfig" ALTER COLUMN "walletNumber" SET DEFAULT '';

UPDATE "OperationsConfig" SET "bankAccountNumber" = '' WHERE "bankAccountNumber" = 'PS92PALS04581234567890';
UPDATE "OperationsConfig" SET "walletNumber" = '' WHERE "walletNumber" = '0599-800-900';
UPDATE "OperationsConfig" SET "bankName" = '' WHERE "bankName" = 'بنك فلسطين — حساب جاري';
UPDATE "OperationsConfig" SET "walletName" = '' WHERE "walletName" = 'محفظة PalPay الإلكترونية';
UPDATE "OperationsConfig" SET "paymentBeneficiary" = '' WHERE "paymentBeneficiary" = 'شركة بتكه لتوصيل الطرود';
