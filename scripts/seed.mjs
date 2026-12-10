// Submits the photos in seed/photos/ through the real submit API, so every seeded
// action carries a real score (ticket C5).
// Usage: pnpm seed      (reads PUBLIC_BASE_URL and VENUE_QR_TOKEN from .env.local)
// File names decide the action type: bike*.jpg is "Cycled to TechX", plastic*.jpg is "Plastic collected",
// anything else is "Tree planted".
import { readdirSync, readFileSync } from "node:fs";
import { extname } from "node:path";

const base = process.env.PUBLIC_BASE_URL?.replace(/\/$/, "");
if (!base) {
  console.error("Set PUBLIC_BASE_URL in .env.local first.");
  process.exit(1);
}

const GROUP_CODES = ["TECHX", "KYG", "MGC"];
const VENUE = [0.33142, 32.57064];
// Planting sites around Kampala.
const SITES = [
  [0.3476, 32.5825],
  [0.3136, 32.5811],
  [0.37, 32.61],
  [0.3563, 32.5562],
  [0.2986, 32.6012],
  [0.3829, 32.5714],
  [0.3251, 32.6235],
  [0.3402, 32.5389],
];
const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

const photos = readdirSync("seed/photos").filter((name) => extname(name).toLowerCase() in MIME).sort();
if (photos.length === 0) {
  console.error("No photos in seed/photos/. Add .jpg, .png or .webp files first.");
  process.exit(1);
}

for (const [i, name] of photos.entries()) {
  const cycling = name.toLowerCase().startsWith("bike");
  const plastic = name.toLowerCase().startsWith("plastic");
  const [latitude, longitude] = cycling ? VENUE : SITES[i % SITES.length];
  const form = new FormData();
  form.set("photo", new Blob([readFileSync(`seed/photos/${name}`)], { type: MIME[extname(name).toLowerCase()] }), name);
  form.set("groupCode", cycling ? "TECHX" : GROUP_CODES[i % GROUP_CODES.length]);
  form.set("actionType", cycling ? "Cycled to TechX" : plastic ? "Plastic collected" : "Tree planted");
  form.set("quantity", String(cycling ? 2 + (i % 5) * 1.5 : plastic ? 10 + (i % 3) * 8 : 5 + (i % 4) * 5));
  form.set("latitude", String(latitude));
  form.set("longitude", String(longitude));
  form.set("capturedAt", new Date(Date.now() - i * 3_600_000).toISOString());
  if (cycling && process.env.VENUE_QR_TOKEN) form.set("venueToken", process.env.VENUE_QR_TOKEN);

  const res = await fetch(`${base}/api/actions`, { method: "POST", body: form });
  const body = await res.text();
  console.log(`${name}: ${res.status} ${body.slice(0, 200)}`);
}
