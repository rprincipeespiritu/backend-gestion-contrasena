import assert from "node:assert/strict";
import { test } from "node:test";
import { freeItemLimit, serializePlan } from "../src/plan.js";

test("free plan defaults to 100 active items; premium and trial remain unlimited", (t) => {
  const before = process.env.FREE_ITEM_LIMIT;
  t.after(() => { if (before === undefined) delete process.env.FREE_ITEM_LIMIT; else process.env.FREE_ITEM_LIMIT = before; });
  delete process.env.FREE_ITEM_LIMIT;
  const user = { plan: "free", trialEndsAt: null, planExpiresAt: null };
  assert.equal(freeItemLimit(), 100);
  assert.equal(serializePlan(user).limits.items, 100);
  assert.equal(serializePlan({ ...user, plan: "premium" }).limits.items, null);
  assert.equal(serializePlan({ ...user, plan: "trial", trialEndsAt: new Date(Date.now() + 86400000) }).limits.items, null);
  for (const value of ["invalid", "0", "-1", "0.5", ""]) {
    process.env.FREE_ITEM_LIMIT = value;
    assert.equal(freeItemLimit(), 100);
  }
  process.env.FREE_ITEM_LIMIT = "150";
  assert.equal(freeItemLimit(), 150);
});
