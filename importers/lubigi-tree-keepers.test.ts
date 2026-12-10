import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { importPlantings } from "./lubigi-tree-keepers.ts";

const sampleCsv = readFileSync(new URL("../samples/partner-plantings.csv", import.meta.url), "utf8");

test("imports valid rows and rejects invalid rows from partner-plantings.csv", () => {
  const result = importPlantings(sampleCsv);

  assert.equal(result.actions.length, 17);
  assert.equal(result.rejected.length, 3);

  assert.deepEqual(result.actions[0], {
    actionType: "Tree planted",
    quantity: 25,
    latitude: 0.3431,
    longitude: 32.5523,
    capturedAt: "2026-08-03",
    site: "Lubigi wetland edge",
    species: "Musizi",
  });

  const missingGps = result.actions.find((a) => a.species === "Grevillea" && a.site === "Kyebando hill");
  assert.deepEqual(missingGps, {
    actionType: "Tree planted",
    quantity: 20,
    latitude: null,
    longitude: null,
    capturedAt: "2026-08-24",
    site: "Kyebando hill",
    species: "Grevillea",
  });

  assert.equal(result.rejected[0].row, 15);
  assert.match(result.rejected[0].reason, /about 10/i);
  assert.match(result.rejected[0].reason, /whole number/i);

  assert.equal(result.rejected[1].row, 20);
  assert.match(result.rejected[1].reason, /31\/09\/2026/);
  assert.match(result.rejected[1].reason, /date/i);

  assert.equal(result.rejected[2].row, 21);
  assert.match(result.rejected[2].reason, /3\.3382, 52\.5760/);
  assert.match(result.rejected[2].reason, /outside Uganda/i);
});
