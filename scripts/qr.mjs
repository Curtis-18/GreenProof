// Writes the two demo QR codes to public/qr/ (ticket C6).
// Usage: pnpm qr        (reads PUBLIC_BASE_URL and VENUE_QR_TOKEN from .env.local)
import { mkdirSync } from "node:fs";
import QRCode from "qrcode";

const base = process.env.PUBLIC_BASE_URL?.replace(/\/$/, "");
const token = process.env.VENUE_QR_TOKEN;
if (!base || !token) {
  console.error("Set PUBLIC_BASE_URL and VENUE_QR_TOKEN in .env.local first.");
  process.exit(1);
}
if (!base.startsWith("https://"))
  console.warn(`Warning: ${base} is not HTTPS. Phones will refuse camera access; use the live address for the demo.`);

const codes = {
  "app.png": `${base}/submit`,
  "venue.png": `${base}/submit?venue=${encodeURIComponent(token)}`,
};

mkdirSync("public/qr", { recursive: true });
for (const [file, url] of Object.entries(codes)) {
  await QRCode.toFile(`public/qr/${file}`, url, { width: 1200, margin: 2, errorCorrectionLevel: "M" });
  console.log(`public/qr/${file} -> ${url}`);
}
