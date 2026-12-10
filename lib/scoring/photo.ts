import sharp from "sharp";
import { STORED_PHOTO_MAX_PX } from "./config.ts";

// Decodes any image sharp reads, turns it upright and re-encodes it as JPEG.
// Re-encoding drops all metadata, so the photo's EXIF GPS never reaches the public uploads folder.
export const normalizePhoto = (input: Buffer) =>
  sharp(input)
    .rotate()
    .resize(STORED_PHOTO_MAX_PX, STORED_PHOTO_MAX_PX, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 82, mozjpeg: true })
    .toBuffer();

// Perceptual hash (pHash): 32×32 greyscale, 2-D DCT, the 8×8 lowest frequencies, each bit set if above the median.
const SIZE = 32;
const LOW = 8;
const COS = Array.from({ length: LOW }, (_, u) =>
  Array.from({ length: SIZE }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / (2 * SIZE))),
);

export const phashFromPixels = (pixels: ArrayLike<number>): string => {
  const coefficients: number[] = [];
  for (let v = 0; v < LOW; v++) {
    for (let u = 0; u < LOW; u++) {
      let sum = 0;
      for (let y = 0; y < SIZE; y++) {
        const cy = COS[v][y];
        for (let x = 0; x < SIZE; x++) sum += COS[u][x] * cy * pixels[y * SIZE + x];
      }
      coefficients.push(sum);
    }
  }
  // The DC term (average brightness) is left out of the median: 63 values, so the middle one is index 31.
  const ac = coefficients.slice(1).sort((a, b) => a - b);
  const median = ac[(ac.length - 1) / 2];
  let hex = "";
  for (let i = 0; i < coefficients.length; i += 4) {
    let nibble = 0;
    for (let j = i; j < i + 4; j++) nibble = (nibble << 1) | (coefficients[j] > median ? 1 : 0);
    hex += nibble.toString(16);
  }
  return hex;
};

export const phash = async (image: Buffer) => {
  const pixels = await sharp(image).rotate().greyscale().resize(SIZE, SIZE, { fit: "fill" }).raw().toBuffer();
  return phashFromPixels(pixels);
};

// Number of differing bits between two 16-digit hex hashes.
export const hammingDistance = (a: string, b: string) => {
  let count = 0;
  for (let i = 0; i < 16; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) {
      count += x & 1;
      x >>= 1;
    }
  }
  return count;
};
