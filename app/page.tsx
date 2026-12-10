"use client";

import { useEffect, useState } from "react";
import type { Stats } from "@/lib/types";

// Placeholder for ticket C4 (public dashboard).
export default function Home() {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    const load = () =>
      fetch("/api/stats")
        .then((r) => r.json())
        .then(setStats)
        .catch(() => {});
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  const counters = [
    ["Verified actions", stats?.totals.verifiedActions],
    ["Trees verified", stats?.totals.treesVerified],
    ["kg CO2e avoided", stats?.totals.kgCo2eAvoided],
  ] as const;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 p-6">
      <h1 className="text-3xl font-semibold">GreenProof</h1>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {counters.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-zinc-200 p-4">
            <div className="text-4xl font-semibold">{value ?? "–"}</div>
            <div className="text-sm text-zinc-600">{label}</div>
          </div>
        ))}
      </div>
      <p className="text-sm text-zinc-600">Dashboard placeholder. Map and leaderboard arrive with ticket C4.</p>
    </main>
  );
}
