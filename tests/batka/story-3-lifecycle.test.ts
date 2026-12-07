import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canTransition,
  editOrderAddresses,
  recordDeliveryFailure,
  requestOrCancelOrder,
  resolveDeliveryFailureByAdmin,
  toCustomerOrderView,
  type LifecycleOrder,
} from "../../server/modules/orders/lifecycle.ts";
import type { Address } from "../../server/shared/types.ts";

function makeAddr(area: string): Address {
  return {
    governorate: "GAZA",
    city: "Gaza City",
    area,
    neighborhood: "Al-Rimal",
    details: "Street 10",
  };
}

function makeOrder(overrides?: Partial<LifecycleOrder>): LifecycleOrder {
  const now = new Date("2026-11-30T10:00:00Z");
  return {
    orderId: "ord_1",
    trackingNumber: "BTK-2026-0001",
    ownerId: "cust_1",
    status: "AWAITING_COURIER_ASSIGNMENT",
    pickupAddress: makeAddr("Rimal"),
    deliveryAddress: makeAddr("Tel Al-Hawa"),
    assignedCourierId: null,
    assignedCourierName: null,
    assignedCourierPhone: null,
    assignedCourierRating: null,
    assignedCourierDeliveryCount: null,
    failureReason: null,
    retryFeeAmount: 0,
    timeline: [
      { status: "CREATED", occurredAt: now },
      { status: "AWAITING_COURIER_ASSIGNMENT", occurredAt: now },
    ],
    pendingRequest: null,
    ...overrides,
  };
}

describe("Story 3: Order Lifecycle, Modifications, Cancellations & Delivery Exceptions", () => {
  it("ac_3_1: allows direct address edit and cancellation before courier assignment", () => {
    const now = new Date("2026-11-30T10:05:00Z");
    const order = makeOrder({ status: "AWAITING_COURIER_ASSIGNMENT" });

    const editRes = editOrderAddresses(
      order,
      "cust_1",
      "CUSTOMER",
      { deliveryAddress: makeAddr("Al-Nasser") },
      now,
      "req_1",
    );
    assert.equal(editRes.ok, true);
    if (editRes.ok) {
      assert.equal(editRes.mode, "APPLIED_DIRECTLY");
      assert.equal(editRes.order.deliveryAddress.area, "Al-Nasser");
    }

    const cancelRes = requestOrCancelOrder(
      order,
      "cust_1",
      "CUSTOMER",
      "Changed mind",
      now,
      "req_2",
    );
    assert.equal(cancelRes.ok, true);
    if (cancelRes.ok) {
      assert.equal(cancelRes.mode, "APPLIED_DIRECTLY");
      assert.equal(cancelRes.order.status, "CANCELLED");
      assert.equal(
        cancelRes.order.timeline[cancelRes.order.timeline.length - 1].status,
        "CANCELLED",
      );
    }
  });

  it("ac_3_2: routes post-assignment edits and cancellations to Admin approval queue", () => {
    const now = new Date("2026-11-30T10:15:00Z");
    const order = makeOrder({
      status: "COURIER_ASSIGNED",
      assignedCourierId: "drv_1",
      assignedCourierName: "Khaled",
    });

    const cancelReq = requestOrCancelOrder(
      order,
      "cust_1",
      "CUSTOMER",
      "Need to cancel after assignment",
      now,
      "req_3",
    );
    assert.equal(cancelReq.ok, true);
    if (cancelReq.ok) {
      assert.equal(cancelReq.mode, "QUEUED_FOR_ADMIN");
      assert.equal(cancelReq.order.status, "COURIER_ASSIGNED");
      assert.equal(cancelReq.request.status, "PENDING_ADMIN");

      // Second duplicate pending request is blocked
      const dupReq = editOrderAddresses(
        cancelReq.order,
        "cust_1",
        "CUSTOMER",
        { deliveryAddress: makeAddr("Sabra") },
        now,
        "req_4",
      );
      assert.equal(dupReq.ok, false);
      if (!dupReq.ok) {
        assert.equal(dupReq.error, "PendingRequestExists");
      }
    }
  });

  it("ac_3_3: records DELIVERY_FAILED with structured reason and lets Admin decide retry or return", () => {
    const now = new Date("2026-11-30T11:00:00Z");
    const order = makeOrder({
      status: "OUT_FOR_DELIVERY",
      assignedCourierId: "drv_1",
      assignedCourierName: "Khaled",
    });

    const failRes = recordDeliveryFailure(
      order,
      "drv_1",
      "RECIPIENT_ABSENT",
      now,
    );
    assert.equal(failRes.ok, true);
    if (!failRes.ok) return;

    assert.equal(failRes.order.status, "DELIVERY_FAILED");
    assert.equal(failRes.order.failureReason, "RECIPIENT_ABSENT");

    const retryRes = resolveDeliveryFailureByAdmin(
      failRes.order,
      { action: "RETRY", extraFeeAmount: 5 },
      new Date("2026-11-30T12:00:00Z"),
    );
    assert.equal(retryRes.ok, true);
    if (retryRes.ok) {
      assert.equal(retryRes.order.status, "OUT_FOR_DELIVERY");
      assert.equal(retryRes.order.retryFeeAmount, 5);
    }
  });

  it("ac_3_4: exposes chronological timeline and courier display name only to customer", () => {
    const order = makeOrder({
      status: "COURIER_ASSIGNED",
      assignedCourierId: "drv_1",
      assignedCourierName: "Khaled",
      assignedCourierPhone: "0599888999",
      assignedCourierRating: 4.9,
      assignedCourierDeliveryCount: 320,
    });

    const view = toCustomerOrderView(order);
    assert.equal(view.courierDisplayName, "Khaled");
    assert.equal(view.timeline.length, 2);
    assert.equal("assignedCourierPhone" in view, false);
    assert.equal("assignedCourierRating" in view, false);
    assert.equal("assignedCourierDeliveryCount" in view, false);
  });

  it("ac_3_fsm_invariant: rejects invalid state jumps such as CREATED -> DELIVERED", () => {
    assert.equal(canTransition("CREATED", "DELIVERED"), false);
    assert.equal(canTransition("DELIVERED", "CANCELLED"), false);
    assert.equal(canTransition("OUT_FOR_DELIVERY", "DELIVERED"), true);
  });
});
