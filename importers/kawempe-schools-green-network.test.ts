import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importPlantings } from "./kawempe-schools-green-network.ts";

const sampleCsv = readFileSync(
  new URL("../samples/kawempe-schools-plantings.csv", import.meta.url),
  "utf8",
);

test("imports valid rows and rejects invalid rows from kawempe-schools-plantings.csv", () => {
  const result = importPlantings(sampleCsv);

  assert.equal(result.actions.length, 12);
  assert.equal(result.rejected.length, 3);

  assert.deepEqual(result.actions[0], {
    actionType: "Tree planted",
    quantity: 8,
    latitude: 0.3781,
    longitude: 32.5582,
    capturedAt: "2026-09-02",
    site: "Hillview Primary",
    species: "Mango",
  });

  const missingGps = result.actions.find(
    (a) => a.site === "Sunrise Primary" && a.species === "Mango",
  );
  assert.deepEqual(missingGps, {
    actionType: "Tree planted",
    quantity: 5,
    latitude: null,
    longitude: null,
    capturedAt: "2026-09-16",
    site: "Sunrise Primary",
    species: "Mango",
  });

  assert.equal(result.rejected[0].row, 5);
  assert.match(result.rejected[0].reason, /ten/i);
  assert.match(result.rejected[0].reason, /whole number/i);

  assert.equal(result.rejected[1].row, 9);
  assert.match(result.rejected[1].reason, /2026-09-31/);
  assert.match(result.rejected[1].reason, /date/i);

  assert.equal(result.rejected[2].row, 14);
  assert.match(result.rejected[2].reason, /0\.3780, 3\.2558/);
  assert.match(result.rejected[2].reason, /outside Uganda/i);
});

test("supports comma-separated files and quoted fields containing delimiters", () => {
  const csv = [
    "School,Class,Teacher,Date,Tree type,Trees,Latitude,Longitude",
    '"Hillview, Upper Campus",P6,Mr. Ssali,2026-09-02,"Mango, grafted",4,0.3781,32.5582',
  ].join("\n");

  const result = importPlantings(csv);
  assert.equal(result.rejected.length, 0);
  assert.deepEqual(result.actions, [
    {
      actionType: "Tree planted",
      quantity: 4,
      latitude: 0.3781,
      longitude: 32.5582,
      capturedAt: "2026-09-02",
      site: "Hillview, Upper Campus",
      species: "Mango, grafted",
    },
  ]);
});
