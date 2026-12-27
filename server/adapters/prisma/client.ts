import { PrismaClient, type Prisma } from "@prisma/client";

/**
 * Money columns are exact decimals in the database. The application works with
 * plain numbers, so the client converts them on the way out; writes accept
 * numbers and the column rounds them to two places.
 */
const toNumber = (value: Prisma.Decimal): number => value.toNumber();
const toOptionalNumber = (value: Prisma.Decimal | null): number | null =>
  value === null ? null : value.toNumber();

function createClient() {
  return new PrismaClient().$extends({
    result: {
      operationsConfig: {
        baseFee: { needs: { baseFee: true }, compute: (row) => toNumber(row.baseFee) },
        perKmRate: { needs: { perKmRate: true }, compute: (row) => toNumber(row.perKmRate) },
        minFee: { needs: { minFee: true }, compute: (row) => toNumber(row.minFee) },
      },
      merchantAgreement: {
        baseFee: { needs: { baseFee: true }, compute: (row) => toNumber(row.baseFee) },
        perKmRate: { needs: { perKmRate: true }, compute: (row) => toNumber(row.perKmRate) },
      },
      order: {
        feeAmount: { needs: { feeAmount: true }, compute: (row) => toNumber(row.feeAmount) },
        driverFee: { needs: { driverFee: true }, compute: (row) => toOptionalNumber(row.driverFee) },
        returnCharge: { needs: { returnCharge: true }, compute: (row) => toOptionalNumber(row.returnCharge) },
        courierReturnFee: { needs: { courierReturnFee: true }, compute: (row) => toOptionalNumber(row.courierReturnFee) },
        discountAmount: {
          needs: { discountAmount: true },
          compute: (row) => toNumber(row.discountAmount),
        },
        parcelValue: { needs: { parcelValue: true }, compute: (row) => toNumber(row.parcelValue) },
        retryFeeAmount: {
          needs: { retryFeeAmount: true },
          compute: (row) => toNumber(row.retryFeeAmount),
        },
      },
      paymentTransaction: {
        amount: { needs: { amount: true }, compute: (row) => toNumber(row.amount) },
      },
      payout: {
        amount: { needs: { amount: true }, compute: (row) => toNumber(row.amount) },
      },
      discountCode: {
        value: { needs: { value: true }, compute: (row) => toNumber(row.value) },
        maxDiscount: { needs: { maxDiscount: true }, compute: (row) => toOptionalNumber(row.maxDiscount) },
        minFee: { needs: { minFee: true }, compute: (row) => toOptionalNumber(row.minFee) },
      },
      discountRedemption: {
        amount: { needs: { amount: true }, compute: (row) => toNumber(row.amount) },
      },
      sortingLegFee: {
        amount: { needs: { amount: true }, compute: (row) => toNumber(row.amount) },
      },
      courierDeduction: {
        amount: { needs: { amount: true }, compute: (row) => toNumber(row.amount) },
      },
      refundRequest: {
        amount: { needs: { amount: true }, compute: (row) => toOptionalNumber(row.amount) },
      },
      serviceZone: {
        deliveryFee: {
          needs: { deliveryFee: true },
          compute: (row) => toOptionalNumber(row.deliveryFee),
        },
      },
      zonePricingRule: {
        fixedFee: { needs: { fixedFee: true }, compute: (row) => toNumber(row.fixedFee) },
        expressFee: {
          needs: { expressFee: true },
          compute: (row) => toOptionalNumber(row.expressFee),
        },
      },
    },
  });
}

export type Db = ReturnType<typeof createClient>;
/** The client handed to an interactive transaction. */
export type Tx = Parameters<Parameters<Db["$transaction"]>[0]>[0];

const globalForPrisma = globalThis as unknown as { prisma?: Db };

export const prisma: Db = globalForPrisma.prisma ?? createClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
