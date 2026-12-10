import { getStats } from "@/lib/store";
import type { Stats } from "@/lib/types";

const TTL_MS = 5000;

let cached: { stats: Stats; at: number } | undefined;
let pending: Promise<Stats> | undefined;

// Call after a reviewer decision or a new action so the next poll shows fresh totals.
export const clearStatsCache = () => {
  cached = undefined;
};

export const getCachedStats = async (): Promise<Stats> => {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.stats;
  pending ??= getStats()
    .then((stats) => {
      cached = { stats, at: Date.now() };
      return stats;
    })
    .finally(() => {
      pending = undefined;
    });
  try {
    return await pending;
  } catch (error) {
    if (cached) return cached.stats;
    throw error;
  }
};
