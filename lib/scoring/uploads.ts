import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

// Photos are saved under public/uploads/ (Git ignores it). `next start` only serves files that were in
// public/ at build time, so they are served through GET /api/actions/photos/[file] instead.
const UPLOADS = path.join(process.cwd(), "public", "uploads");
const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;

export const photoUrlFor = (name: string) => `/api/actions/photos/${name}`;

export const savePhoto = async (jpeg: Buffer) => {
  const name = `${randomUUID()}.jpg`;
  await mkdir(UPLOADS, { recursive: true });
  await writeFile(path.join(UPLOADS, name), jpeg);
  return photoUrlFor(name);
};

// Null for anything that is not one of our file names, so no path can escape the folder.
export const readPhoto = async (name: string) => {
  if (!NAME.test(name)) return null;
  return readFile(path.join(UPLOADS, name)).catch(() => null);
};
