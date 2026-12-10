import assert from "node:assert/strict";
import { test } from "node:test";
import { quantityText, reportBlocks, reportTitle } from "./report.ts";
import type { Action, EmissionFactor, Group } from "./types.ts";

const group: Group = {
  id: "group-1",
  name: "TechX Riders",
  code: "TECHX",
  type: "Event",
  district: "Kampala",
  verifiedActions: 2,
  treesVerified: 3,
  plasticCollected: 0,
  kgCo2eAvoided: 0.66,
  reportUrl: null,
};

const action = (n: number, overrides: Partial<Action> = {}): Action => ({
  id: `page-${n}`,
  actionId: `GP-${String(n).padStart(4, "0")}`,
  groupId: group.id,
  actionType: "Tree planted",
  quantity: 3,
  photoUrl: `/api/actions/photos/${n}.jpg`,
  latitude: 0.33142,
  longitude: 32.57064,
  capturedAt: "2026-12-10T11:30:00.000Z",
  aiScore: 0.95,
  aiReason: "A seedling in fresh soil.",
  duplicate: false,
  locationScore: 1,
  confidence: 97,
  status: "Auto-verified",
  venueCheckIn: false,
  emissionsAvoidedKg: 0,
  ...overrides,
});

const factor: EmissionFactor = {
  id: "factor-1",
  name: "Average car, per km",
  value: 0.16591,
  unit: "km",
  sourceUrl: "https://example.org/factors",
  sourceYear: 2026,
  assumption: "Each trip would otherwise have been made alone in an average car.",
};

const json = (value: unknown) => JSON.stringify(value);
const input = (actions: Action[], photos = new Map<string, string>()) => ({
  group,
  actions,
  factor,
  generatedAt: new Date("2026-12-10T12:00:00.000Z"),
  photos,
});

test("report title and quantities read naturally", () => {
  assert.equal(reportTitle(group), "Funder report · TechX Riders");
  assert.equal(quantityText({ actionType: "Tree planted", quantity: 1 }), "1 tree");
  assert.equal(quantityText({ actionType: "Tree planted", quantity: 3 }), "3 trees");
  assert.equal(quantityText({ actionType: "Cycled to TechX", quantity: 4.5 }), "4.5 km");
  assert.equal(quantityText({ actionType: "Plastic collected", quantity: 1 }), "1 plastic item");
  assert.equal(quantityText({ actionType: "Plastic collected", quantity: 30 }), "30 plastic items");
});

test("report shows totals, one table row per action, photos, factor and method", () => {
  const cycled = action(2, { actionType: "Cycled to TechX", quantity: 4, emissionsAvoidedKg: 0.66, status: "Approved" });
  const blocks = reportBlocks(input([action(1), cycled], new Map([["GP-0001", "upload-1"]])));
  const text = json(blocks);

  assert.match(text, /"2 verified actions"/);
  assert.match(text, /"3 trees planted"/);
  assert.match(text, /"4 km cycled"/);
  assert.match(text, /"0.66 kg CO2e avoided"/);
  assert.match(text, /10 December 2026 at 15:00/); // Kampala is UTC+3

  const table = blocks.find((b) => "table" in b) as { table: { children: unknown[] } };
  assert.equal(table.table.children.length, 3); // header and two actions
  assert.match(json(table), /notion\.so\/page1/);
  assert.match(json(table), /maps\/search\/\?api=1&query=0\.33142,32\.57064/);

  assert.match(text, /"file_upload":\{"id":"upload-1"\}/);
  assert.match(text, /photo unavailable/); // GP-0002 had no upload
  assert.match(text, /Average car, per km/);
  assert.match(text, /Each trip would otherwise/);
  assert.match(text, /60 % of the score/);
});

test("totals list only the action types the group has verified", () => {
  const plastic = action(3, { actionType: "Plastic collected", quantity: 30 });
  const text = json(reportBlocks(input([plastic])));
  assert.match(text, /"30 plastic items collected"/);
  assert.doesNotMatch(text, /trees planted/);
  assert.doesNotMatch(text, /km cycled/);
  assert.match(text, /"0 kg CO2e avoided"/);
});

test("a short last photo row is padded to keep the columns even", () => {
  const actions = [1, 2, 3, 4].map((n) => action(n));
  const photos = new Map(actions.map((a) => [a.actionId, `upload-${a.actionId}`]));
  const rows = reportBlocks(input(actions, photos)).filter((b) => "column_list" in b) as {
    column_list: { children: unknown[] };
  }[];
  assert.deepEqual(
    rows.map((r) => r.column_list.children.length),
    [3, 3],
  );
});

test("long action lists are split into tables of at most 100 rows", () => {
  const actions = Array.from({ length: 150 }, (_, i) => action(i + 1));
  const tables = reportBlocks(input(actions)).filter((b) => "table" in b) as { table: { children: unknown[] } }[];
  assert.deepEqual(
    tables.map((t) => t.table.children.length),
    [100, 52],
  );
});

test("a group without verified actions says so", () => {
  const text = json(reportBlocks(input([])));
  assert.match(text, /no verified actions yet/);
  assert.doesNotMatch(text, /Photo evidence/);
});
