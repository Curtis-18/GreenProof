import pg from "pg";
import { DUPLICATE_MAX_DISTANCE } from "./config.ts";
import { hammingDistance } from "./photo.ts";

export interface StoredHash {
  hash: string;
  actionId: string;
  photoUrl: string;
}

interface HashStore {
  all(): Promise<StoredHash[]>;
  add(entry: StoredHash): Promise<void>;
}

// Without DATABASE_URL, hashes live in memory and are forgotten when the server restarts.
const g = globalThis as typeof globalThis & { __greenproofHashes?: StoredHash[]; __greenproofHashWarned?: boolean };
const memoryStore: HashStore = {
  async all() {
    return [...(g.__greenproofHashes ??= [])];
  },
  async add(entry) {
    (g.__greenproofHashes ??= []).push(entry);
  },
};

let pool: pg.Pool | undefined;
let ready: Promise<unknown> | undefined;
const db = async () => {
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  ready ??= pool
    .query(
      `CREATE TABLE IF NOT EXISTS photo_hashes (
        id serial PRIMARY KEY,
        hash char(16) NOT NULL,
        action_id text NOT NULL,
        photo_url text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`,
    )
    .catch((error) => {
      ready = undefined; // try again on the next request
      throw error;
    });
  await ready;
  return pool;
};

const postgresStore: HashStore = {
  async all() {
    const { rows } = await (await db()).query<{ hash: string; action_id: string; photo_url: string }>(
      "SELECT hash, action_id, photo_url FROM photo_hashes",
    );
    return rows.map((r) => ({ hash: r.hash, actionId: r.action_id, photoUrl: r.photo_url }));
  },
  async add({ hash, actionId, photoUrl }) {
    await (await db()).query("INSERT INTO photo_hashes (hash, action_id, photo_url) VALUES ($1, $2, $3)", [
      hash,
      actionId,
      photoUrl,
    ]);
  },
};

const store = (): HashStore => {
  if (process.env.DATABASE_URL) return postgresStore;
  if (!g.__greenproofHashWarned) {
    g.__greenproofHashWarned = true;
    console.warn("DATABASE_URL is not set: photo hashes are kept in memory until the server restarts.");
  }
  return memoryStore;
};

// The closest earlier photo within DUPLICATE_MAX_DISTANCE bits, or null.
export const findDuplicate = async (hash: string) => {
  let best: (StoredHash & { distance: number }) | null = null;
  for (const entry of await store().all()) {
    const distance = hammingDistance(entry.hash, hash);
    if (distance <= DUPLICATE_MAX_DISTANCE && (!best || distance < best.distance)) best = { ...entry, distance };
  }
  return best;
};

export const recordHash = (entry: StoredHash) => store().add(entry);
