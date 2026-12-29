-- Couriers mostly ride a bicycle or an electric bike.
ALTER TYPE "VehicleType" ADD VALUE IF NOT EXISTS 'ELECTRIC_BIKE';
