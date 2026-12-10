import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import sharp from "sharp";
import { confidence, decide } from "./confidence.ts";
import { AUTO_VERIFY_THRESHOLD, DUPLICATE_MAX_DISTANCE } from "./config.ts";
import { findDuplicate, recordHash } from "./duplicates.ts";
import { distanceKm, locationScore } from "./location.ts";
import { hammingDistance, normalizePhoto, phash } from "./photo.ts";
import { readPhoto, savePhoto } from "./uploads.ts";
import { checkPhoto, parsePhotoCheck, photoPrompt, visionModels, visionProvider } from "./vision.ts";

const KAMPALA = { latitude: 0.3476, longitude: 32.5825 };
const COCIS = { latitude: 0.33142, longitude: 32.57064 };
const FOOD_SCIENCE = { latitude: 0.33753, longitude: 32.56443 };
const ENTEBBE = { latitude: 0.0512, longitude: 32.4637 };
const NAIROBI = { latitude: -1.2921, longitude: 36.8219 };
const NO_GPS = { latitude: null, longitude: null };

const tree = { actionType: "Tree planted" as const, duplicate: false, venueCheckIn: false };
const ride = { actionType: "Cycled to TechX" as const, duplicate: false, venueCheckIn: true };

// Confidence and status

test("high score: a clear tree photo in Uganda is Auto-verified", () => {
  const result = decide({ ...tree, aiScore: 0.9, locationScore: locationScore(KAMPALA, "Tree planted") });
  assert.deepEqual(result, { confidence: 94, status: "Auto-verified" });
});

test("no GPS: location scores 0, which caps confidence at 60 and goes to review", () => {
  assert.equal(locationScore(NO_GPS, "Tree planted"), 0);
  const result = decide({ ...tree, aiScore: 1, locationScore: locationScore(NO_GPS, "Tree planted") });
  assert.deepEqual(result, { confidence: 60, status: "Needs review" });
});

test("duplicate: a perfect score still goes to review", () => {
  const result = decide({ ...tree, aiScore: 1, locationScore: 1, duplicate: true });
  assert.deepEqual(result, { confidence: 100, status: "Needs review" });
});

test("cycling without the venue token goes to review, with it is Auto-verified", () => {
  const at = locationScore(COCIS, "Cycled to TechX");
  assert.equal(decide({ ...ride, aiScore: 1, locationScore: at, venueCheckIn: false }).status, "Needs review");
  assert.equal(decide({ ...ride, aiScore: 1, locationScore: at, venueCheckIn: true }).status, "Auto-verified");
});

test("the threshold is inclusive: 80 is Auto-verified, 79 is not", () => {
  assert.equal(AUTO_VERIFY_THRESHOLD, 80);
  assert.equal(confidence(2 / 3, 1), 80);
  assert.equal(decide({ ...tree, aiScore: 2 / 3, locationScore: 1 }).status, "Auto-verified");
  assert.equal(confidence(0.65, 1), 79);
  assert.equal(decide({ ...tree, aiScore: 0.65, locationScore: 1 }).status, "Needs review");
});

test("scores outside 0 to 1 are clamped", () => {
  assert.equal(confidence(7, 1), 100);
  assert.equal(confidence(-1, 0), 0);
  assert.equal(confidence(Number.NaN, 1), 40);
});

// Location

test("location: inside Uganda scores 1, outside scores 0", () => {
  assert.equal(locationScore(KAMPALA, "Tree planted"), 1);
  assert.equal(locationScore(ENTEBBE, "Tree planted"), 1);
  assert.equal(locationScore(NAIROBI, "Tree planted"), 0);
});

test("plastic collected: anywhere in Uganda, auto-verified on a clear photo", () => {
  assert.equal(locationScore(KAMPALA, "Plastic collected"), 1);
  assert.equal(locationScore(NAIROBI, "Plastic collected"), 0);
  const result = decide({
    actionType: "Plastic collected",
    aiScore: 0.9,
    locationScore: locationScore(KAMPALA, "Plastic collected"),
    duplicate: false,
    venueCheckIn: false,
  });
  assert.equal(result.status, "Auto-verified");
  assert.match(photoPrompt("Plastic collected"), /plastic waste such as bottles or bags/);
});

test("location: cycling must be within 2 km of either venue", () => {
  assert.equal(locationScore(COCIS, "Cycled to TechX"), 1);
  assert.equal(locationScore(FOOD_SCIENCE, "Cycled to TechX"), 1);
  assert.equal(locationScore(ENTEBBE, "Cycled to TechX"), 0);
  assert.ok(distanceKm(COCIS.latitude, COCIS.longitude, ENTEBBE.latitude, ENTEBBE.longitude) > 30);
});

// Perceptual hash

const noise = (seed: number, size = 256) => {
  const pixels = Buffer.alloc(size * size * 3);
  let x = seed;
  for (let i = 0; i < pixels.length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    pixels[i] = x >> 23;
  }
  // Blur so the image has structure at the low frequencies the hash looks at.
  return sharp(pixels, { raw: { width: size, height: size, channels: 3 } }).blur(12).png().toBuffer();
};

test("pHash: the same photo re-encoded is a duplicate, a different photo is not", async () => {
  const original = await noise(1);
  const reencoded = await sharp(original).resize(200).jpeg({ quality: 50 }).toBuffer();
  const other = await noise(2);

  const [a, b, c] = await Promise.all([phash(original), phash(reencoded), phash(other)]);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.ok(hammingDistance(a, b) <= DUPLICATE_MAX_DISTANCE, `re-encoded distance ${hammingDistance(a, b)}`);
  assert.ok(hammingDistance(a, c) > DUPLICATE_MAX_DISTANCE, `different distance ${hammingDistance(a, c)}`);
});

test("hamming distance counts differing bits", () => {
  assert.equal(hammingDistance("0000000000000000", "0000000000000000"), 0);
  assert.equal(hammingDistance("0000000000000000", "ffffffffffffffff"), 64);
  assert.equal(hammingDistance("8000000000000001", "0000000000000000"), 2);
});

test("duplicate lookup (in memory without DATABASE_URL) finds a photo sent twice", async () => {
  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const jpeg = await normalizePhoto(await noise(3));
    const hash = await phash(jpeg);
    assert.equal(await findDuplicate(hash), null);
    await recordHash({ hash, actionId: "GP-TEST", photoUrl: "/uploads/test.jpg" });
    const again = await phash(await normalizePhoto(jpeg));
    assert.equal((await findDuplicate(again))?.actionId, "GP-TEST");
    assert.equal(await findDuplicate(await phash(await noise(4))), null);
  } finally {
    if (saved !== undefined) process.env.DATABASE_URL = saved;
  }
});

test("normalizePhoto shrinks to 1280 px and strips metadata", async () => {
  const big = await sharp(await noise(5, 256))
    .resize(3000, 2000)
    .withMetadata({ exif: { IFD0: { Copyright: "secret" } } })
    .jpeg()
    .toBuffer();
  const meta = await sharp(await normalizePhoto(big)).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(Math.max(meta.width ?? 0, meta.height ?? 0), 1280);
  assert.equal(meta.exif, undefined);
});

test("uploaded photos are saved and read back, and nothing else can be read", async () => {
  const jpeg = await normalizePhoto(await noise(6));
  const url = await savePhoto(jpeg);
  assert.match(url, /^\/api\/actions\/photos\/[0-9a-f-]{36}\.jpg$/);
  assert.deepEqual(await readPhoto(url.split("/").pop()!), jpeg);
  await rm(path.join(process.cwd(), "public", "uploads", url.split("/").pop()!));
  for (const name of ["../../package.json", "..%2F..%2Fpackage.json", "package.json", "x.jpg"]) {
    assert.equal(await readPhoto(name), null, name);
  }
});

// Vision

test("vision reply parsing tolerates text around the JSON and clamps the score", () => {
  assert.deepEqual(parsePhotoCheck('{"score": 0.82, "reason": "A seedling in fresh soil."}'), {
    score: 0.82,
    reason: "A seedling in fresh soil.",
  });
  assert.equal(parsePhotoCheck('```json\n{"score": 1.7, "reason": "x"}\n```').score, 1);
  assert.equal(parsePhotoCheck('{"score": "0.5", "reason": "x"}').score, 0.5);
  assert.throws(() => parsePhotoCheck("I cannot tell."));
  assert.throws(() => parsePhotoCheck('{"reason": "no score"}'));
});

test("VISION_MODEL picks the provider", () => {
  assert.equal(visionProvider("claude-opus-5-5").name, "Claude");
  assert.equal(visionProvider("gemini-2.5-flash").name, "Gemini");
  assert.equal(visionProvider("gpt-5").name, "OpenAI");
});

test("VISION_MODEL can list fallback models", () => {
  assert.deepEqual(visionModels("gemini-3.5-flash, gemini-flash-latest"), ["gemini-3.5-flash", "gemini-flash-latest"]);
  assert.deepEqual(visionModels(""), ["claude-opus-5-5"]);
  const saved = process.env.VISION_MODEL;
  delete process.env.VISION_MODEL;
  try {
    assert.deepEqual(visionModels(), ["claude-opus-5-5"]);
  } finally {
    if (saved !== undefined) process.env.VISION_MODEL = saved;
  }
});

test("an overloaded model falls through to the next one", async () => {
  const saved = { key: process.env.VISION_API_KEY, model: process.env.VISION_MODEL, fetch: globalThis.fetch };
  const asked: string[] = [];
  process.env.VISION_API_KEY = "test-key";
  process.env.VISION_MODEL = "gemini-busy,gemini-free";
  globalThis.fetch = (async (url: string | URL) => {
    const model = /models\/([^:]+):/.exec(String(url))?.[1] ?? "";
    asked.push(model);
    if (model === "gemini-busy") return new Response('{"error":{"code":503}}', { status: 503 });
    const text = JSON.stringify({ score: 0.9, reason: "A seedling in fresh soil." });
    return Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
  }) as typeof fetch;
  const silence = console.error;
  console.error = () => {};
  try {
    const result = await checkPhoto(Buffer.from("jpeg"), "Tree planted");
    assert.deepEqual(asked, ["gemini-busy", "gemini-free"]);
    assert.deepEqual(result, { score: 0.9, reason: "A seedling in fresh soil." });
  } finally {
    console.error = silence;
    globalThis.fetch = saved.fetch;
    for (const [name, value] of [["VISION_API_KEY", saved.key], ["VISION_MODEL", saved.model]] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});

test("without a vision key the photo check scores 0 and says why", async () => {
  const saved = process.env.VISION_API_KEY;
  process.env.VISION_API_KEY = "";
  try {
    const result = await checkPhoto(Buffer.from("not used"), "Tree planted");
    assert.equal(result.score, 0);
    assert.match(result.reason, /reviewer/);
  } finally {
    if (saved !== undefined) process.env.VISION_API_KEY = saved;
  }
});
