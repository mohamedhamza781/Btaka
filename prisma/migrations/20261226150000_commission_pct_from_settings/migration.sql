-- The driver commission is set in the settings; there is no built-in value.
-- A value already saved is kept.
ALTER TABLE "OperationsConfig" ALTER COLUMN "driverCommissionPct" DROP NOT NULL,
ALTER COLUMN "driverCommissionPct" DROP DEFAULT;
