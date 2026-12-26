import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isPickupLeg } from "../../server/modules/dispatch/pickup-leg.ts";

describe("The courier carrying a store parcel to a sorting point does not see the recipient", () => {
  it("hides the recipient for a standard parcel before and during the pickup leg", () => {
    assert.equal(isPickupLeg({ serviceType: "STANDARD", sortingStage: null }), true);
    assert.equal(isPickupLeg({ serviceType: "STANDARD", sortingStage: "PICKUP_FOR_SORTING" }), true);
  });

  it("shows it once the parcel is sorted for delivery, and for express parcels", () => {
    assert.equal(isPickupLeg({ serviceType: "STANDARD", sortingStage: "SORTED_FOR_DELIVERY" }), false);
    assert.equal(isPickupLeg({ serviceType: "STANDARD", sortingStage: "IN_SORTING_CENTER" }), false);
    assert.equal(isPickupLeg({ serviceType: "EXPRESS", sortingStage: null }), false);
  });
});
