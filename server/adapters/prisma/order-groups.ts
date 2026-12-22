import type { Prisma } from "@prisma/client";
import type { Db, Tx } from "./client.ts";
import type { OrderGroup } from "../../modules/admin/order-totals.ts";

const CONFIRMED: Prisma.OrderWhereInput = { payment: { is: { status: "CONFIRMED" } } };
const UNCONFIRMED: Prisma.OrderWhereInput = {
  OR: [{ payment: { is: null } }, { payment: { is: { status: { not: "CONFIRMED" } } } }],
};

/** Lets the database count identical orders instead of sending every row (AC 23.1). */
export async function groupOrders(db: Db | Tx, where: Prisma.OrderWhereInput = {}): Promise<OrderGroup[]> {
  const group = async (payment: Prisma.OrderWhereInput, paymentConfirmed: boolean) => {
    const rows = await db.order.groupBy({
      by: ["status", "courierId", "merchantId", "isB2B", "feeAmount", "parcelValue", "driverFee"],
      where: { AND: [where, payment] },
      _count: { _all: true },
    });
    return rows.map((row) => ({
      status: row.status,
      courierId: row.courierId,
      merchantId: row.merchantId,
      isB2B: row.isB2B,
      // Grouped columns come back as decimals; the client mapping does not apply here.
      feeAmount: Number(row.feeAmount),
      parcelValue: Number(row.parcelValue),
      driverFee: row.driverFee === null ? null : Number(row.driverFee),
      paymentConfirmed,
      count: row._count._all,
    }));
  };
  const [confirmed, unconfirmed] = await Promise.all([group(CONFIRMED, true), group(UNCONFIRMED, false)]);
  return [...confirmed, ...unconfirmed];
}
