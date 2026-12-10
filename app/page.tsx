"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ACTION_TYPES } from "@/lib/types";
import type { Stats } from "@/lib/types";
import { ACTION_COLORS } from "./action-colors";

const DashboardMap = dynamic(() => import("./dashboard-map"), { ssr: false });

const POLL_MS = 5000;
const whole = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function Counter({ label, value, children }: { label: string; value: string | null; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-sm sm:p-6">
      <div className="text-sm font-medium uppercase tracking-wide text-emerald-800">{label}</div>
      <div key={value} className="counter-value mt-2 text-5xl font-semibold tabular-nums text-zinc-900 sm:text-6xl">
        {value ?? "–"}
      </div>
      {children}
    </div>
  );
}

export default function Home() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const res = await fetch("/api/stats", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        setStats(await res.json());
        setOffline(false);
      } catch {
        setOffline(true);
      }
    };
    load();
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, []);

  const factor = stats?.factor;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-emerald-900 sm:text-4xl">GreenProof</h1>
          <p className="text-zinc-600">Verified green actions by community groups</p>
        </div>
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-2 text-sm text-zinc-600">
            <span className={`h-2.5 w-2.5 rounded-full ${offline ? "bg-amber-500" : "bg-emerald-500"}`} />
            {offline ? "Reconnecting" : "Live"}
          </span>
          <Link
            href="/submit"
            className="rounded-full bg-emerald-700 px-5 py-2.5 font-medium text-white hover:bg-emerald-800"
          >
            Submit an action
          </Link>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Counter label="Verified actions" value={stats && whole.format(stats.totals.verifiedActions)} />
        <Counter label="Trees verified" value={stats && whole.format(stats.totals.treesVerified)} />
        <Counter label="Plastic items collected" value={stats && whole.format(stats.totals.plasticCollected)} />
        <Counter label="kg CO2e avoided" value={stats && oneDecimal.format(stats.totals.kgCo2eAvoided)}>
          {factor && (
            <p className="mt-3 text-xs leading-relaxed text-zinc-600">
              Cycling only: km × {factor.value} kg CO2e ({factor.name}). {factor.assumption}{" "}
              {factor.sourceUrl && (
                <a href={factor.sourceUrl} target="_blank" rel="noreferrer" className="underline">
                  Source ({factor.sourceYear})
                </a>
              )}
            </p>
          )}
        </Counter>
      </section>

      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="overflow-hidden rounded-2xl border border-emerald-900/10 bg-white shadow-sm lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
            <h2 className="font-semibold text-zinc-900">Where it happened</h2>
            <div className="flex gap-4 text-sm text-zinc-600">
              {ACTION_TYPES.map((type) => (
                <span key={type} className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-full" style={{ background: ACTION_COLORS[type] }} />
                  {type}
                </span>
              ))}
            </div>
          </div>
          <div className="h-80 sm:h-[26rem]">
            <DashboardMap points={stats?.mapPoints ?? []} />
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-900/10 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-zinc-900">Leaderboard</h2>
          <ol className="mt-3 divide-y divide-zinc-100">
            {stats?.leaderboard.map((row, i) => (
              <li key={row.groupId} className="flex items-center gap-3 py-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-emerald-50 font-semibold text-emerald-800">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-zinc-900">{row.name}</div>
                  <div className="text-sm text-zinc-600">
                    {whole.format(row.treesVerified)} trees · {whole.format(row.plasticCollected)} plastic ·{" "}
                    {oneDecimal.format(row.kgCo2eAvoided)} kg CO2e
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-semibold tabular-nums text-zinc-900">
                    {whole.format(row.verifiedActions)}
                  </div>
                  <div className="text-xs text-zinc-500">verified</div>
                </div>
              </li>
            ))}
          </ol>
          {stats?.leaderboard.length === 0 && <p className="mt-3 text-sm text-zinc-600">No groups yet.</p>}
        </div>
      </section>

      <footer className="text-sm text-zinc-500">
        Every action is checked by AI, by location and for duplicate photos. Low-confidence actions are reviewed by a
        person before they count.
      </footer>
    </main>
  );
}
