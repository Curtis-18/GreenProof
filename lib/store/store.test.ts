import assert from "node:assert/strict";
import { test } from "node:test";
import { CYCLING_FACTOR_NAME } from "../types.ts";
import type { NewAction } from "../types.ts";
import { createAction, getAction, getFactor, getGroupByCode, getStats, listActions } from "./index.ts";

// Runs against whichever store STORE selects. Needs a group with code TECHX.
const base = async (): Promise<NewAction> => {
  const group = await getGroupByCode("TECHX");
  assert.ok(group, "group TECHX must exist");
  return {
    groupId: group.id,
    actionType: "Cycled to TechX",
    quantity: 4,
    photoUrl: "https://example.com/store-test.jpg",
    latitude: 0.33142,
    longitude: 32.57064,
    capturedAt: new Date().toISOString(),
    aiScore: 0.9,
    aiReason: "Store test action",
    duplicate: false,
    locationScore: 1,
    confidence: 94,
    status: "Auto-verified",
    venueCheckIn: true,
  };
};

test("unknown group code returns null", async () => {
  assert.equal(await getGroupByCode("NO-SUCH-CODE"), null);
});

test("cycling factor exists", async () => {
  const factor = await getFactor(CYCLING_FACTOR_NAME);
  assert.ok(factor);
  assert.ok(factor.value > 0);
});

test("a verified action is stored, readable and counted", async () => {
  const before = await getStats();
  const factor = await getFactor(CYCLING_FACTOR_NAME);
  const created = await createAction(await base());

  assert.match(created.actionId, /^GP-\d{4,}$/);
  assert.equal(created.emissionsAvoidedKg, 4 * factor!.value);
  assert.deepEqual(await getAction(created.id), created);
  assert.ok((await listActions()).some((a) => a.id === created.id));

  const after = await getStats();
  assert.equal(after.totals.verifiedActions, before.totals.verifiedActions + 1);
  assert.ok(after.mapPoints.some((p) => p.actionId === created.actionId));
  assert.ok(after.leaderboard.some((row) => row.groupId === created.groupId && row.verifiedActions > 0));
});

test("a Needs review action is stored but not counted", async () => {
  const before = await getStats();
  await createAction({ ...(await base()), status: "Needs review", confidence: 40 });
  const after = await getStats();
  assert.equal(after.totals.verifiedActions, before.totals.verifiedActions);
});
