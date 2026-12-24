import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { merchantStageInfo, type MerchantStageOrder } from "../../client/src/utils/merchant-stages.ts";

const base: MerchantStageOrder = {
  status: "AWAITING_COURIER_ASSIGNMENT",
  serviceType: "STANDARD",
  opsStatus: "APPROVED",
  feeAmount: 12,
  assignedCourier: null,
};

describe("merchant order stages follow the kind of order", () => {
  it("an urgent order has four stages and a normal one five", () => {
    assert.equal(merchantStageInfo({ ...base, serviceType: "EXPRESS" }).steps.length, 4);
    assert.equal(merchantStageInfo(base).steps.length, 5);
  });

  it("an unpriced order waits for Operations to set the fee", () => {
    const info = merchantStageInfo({ ...base, opsStatus: "PENDING", feeAmount: 0 });
    assert.equal(info.headline, "بانتظار تحديد السعر");
    assert.equal(info.done, 0);
  });

  it("an urgent order goes from pickup straight to the customer", () => {
    const express = { ...base, serviceType: "EXPRESS", assignedCourier: { name: "Sami" }, courierAccept: "ACCEPTED" };
    assert.equal(merchantStageInfo({ ...express, status: "COURIER_ASSIGNED" }).headline, "استلام الطرد من المتجر");
    const out = merchantStageInfo({ ...express, status: "PARCEL_PICKED_UP" });
    assert.equal(out.headline, "في الطريق للزبون");
    assert.equal(out.done, 2);
  });

  it("a normal order passes the sorting centre before the customer", () => {
    const picked = merchantStageInfo({ ...base, status: "PARCEL_PICKED_UP", sortingStage: "PICKUP_FOR_SORTING" });
    assert.equal(picked.headline, "في الطريق لمركز الفرز");
    const inHub = merchantStageInfo({ ...base, sortingStage: "IN_SORTING_CENTER" });
    assert.equal(inHub.headline, "في مركز الفرز");
    assert.equal(inHub.done, 3);
    const out = merchantStageInfo({
      ...base,
      status: "PARCEL_PICKED_UP",
      sortingStage: "SORTED_FOR_DELIVERY",
      assignedCourier: { name: "Huda" },
    });
    assert.equal(out.headline, "في الطريق للزبون");
  });

  it("delivered, rejected, cancelled and failed orders show their final state", () => {
    assert.equal(merchantStageInfo({ ...base, status: "DELIVERED" }).tone, "done");
    assert.equal(merchantStageInfo({ ...base, opsStatus: "REJECTED", opsNote: "x" }).detail, "x");
    assert.equal(merchantStageInfo({ ...base, status: "CANCELLED" }).tone, "stopped");
    assert.equal(merchantStageInfo({ ...base, status: "DELIVERY_FAILED" }).headline, "تعذر التسليم");
  });
});
