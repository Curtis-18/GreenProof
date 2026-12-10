// Every tunable number in the scoring lives here (build plan, ticket M1).

// Confidence = 100 × (AI × weight + location × weight). 80 or more is Auto-verified.
export const WEIGHTS = { ai: 0.6, location: 0.4 } as const;
export const AUTO_VERIFY_THRESHOLD = 80;

// Cycling must end within this distance of one of the venues.
export const VENUE_RADIUS_KM = 2;
export const VENUES = [
  { name: "CoCIS Block A", latitude: 0.33142, longitude: 32.57064 }, // pitch, Friday 11 December
  { name: "School of Food Science", latitude: 0.33753, longitude: 32.56443 }, // D-Day, Saturday 12 December
] as const;

// Uganda's bounding box. Coarse: it also covers slivers of the neighbouring countries.
export const UGANDA_BOUNDS = { minLat: -1.48, maxLat: 4.23, minLng: 29.57, maxLng: 35.04 } as const;

// Two photos whose 64-bit perceptual hashes differ in this many bits or fewer count as duplicates.
export const DUPLICATE_MAX_DISTANCE = 8;

// Upload limits.
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const MAX_QUANTITY = 1000;

// Stored photos are re-encoded to JPEG with this long side. Re-encoding also drops EXIF, including GPS.
export const STORED_PHOTO_MAX_PX = 1280;

// The vision call gives up after this long, so a phone sees a result within about 10 seconds.
export const VISION_TIMEOUT_MS = 12_000;
