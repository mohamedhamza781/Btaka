import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { commissionRatio, hasCommission } from "../../server/modules/finance/commission.ts";
import { driverDue } from "../../server/modules/finance/ledger.ts";

describe("The driver commission comes only from the settings", () => {
  it("assumes nothing when no percentage is saved", () => {
    assert.equal(commissionRatio(null), 0);
    assert.equal(commissionRatio(undefined), 0);
    assert.equal(hasCommission(null), false);
    assert.equal(driverDue({ feeAmount: 20 }, commissionRatio(null)), 0);
  });

  it("uses the saved percentage, and a typed fee still wins", () => {
    assert.equal(commissionRatio(60), 0.6);
    assert.equal(hasCommission(60), true);
    assert.equal(driverDue({ feeAmount: 20 }, commissionRatio(60)), 12);
    assert.equal(driverDue({ feeAmount: 20, driverFee: 5 }, commissionRatio(60)), 5);
  });
});
