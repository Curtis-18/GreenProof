import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { getSession, sessionIdFromUrl, sessionUrl, startSession } from "./devin.ts";
import { importerPrompt, slugify } from "./onboarding.ts";

const sample = readFileSync(new URL("../samples/partner-plantings.csv", import.meta.url), "utf8");

test("partner names become safe file names", () => {
  assert.equal(slugify("Lubigi Tree Keepers"), "lubigi-tree-keepers");
  assert.equal(slugify("  St. Mary's (Kisubi) Greeners! "), "st-mary-s-kisubi-greeners");
  assert.equal(slugify("***"), "partner");
});

test("the importer prompt carries the partner, the whole sample and the rules", () => {
  const prompt = importerPrompt({
    partner: { name: "Lubigi Tree Keepers", description: "A log book of plantings, typed into a spreadsheet." },
    sampleName: "partner-plantings.csv",
    sample,
    repo: "owner/GreenProof",
  });
  assert.match(prompt, /repository owner\/GreenProof/);
  assert.match(prompt, /Lubigi Tree Keepers/);
  assert.match(prompt, /A log book of plantings/);
  assert.match(prompt, /\(20 rows\)/);
  assert.ok(prompt.includes(sample.trim()));
  assert.match(prompt, /importers\/lubigi-tree-keepers\.ts/);
  assert.match(prompt, /m6-importer-lubigi-tree-keepers/);
  assert.match(prompt, /outside Uganda/);
  assert.ok(prompt.length < 30_000, "Devin's prompt limit");
});

test("the prompt saves the sample under its own name and asks Devin to call back", () => {
  const base = { partner: { name: "Kawempe Schools", description: "" }, sample: "a;b\n1;2\n", repo: "o/r" };
  const prompt = importerPrompt({
    ...base,
    sampleName: "kawempe schools.csv",
    callbackUrl: "https://example.org/api/onboarding",
    pageId: "page-1",
  });
  assert.match(prompt, /samples\/kawempe-schools\.csv/);
  assert.match(prompt, /comma or a semicolon/);
  assert.match(prompt, /curl -s -X POST https:\/\/example\.org\/api\/onboarding .*"pageId":"page-1"/);
  assert.doesNotMatch(importerPrompt({ ...base, sampleName: "x.csv" }), /curl/);
});

test("session links and IDs convert both ways", () => {
  assert.equal(sessionUrl("devin-abc123"), "https://app.devin.ai/sessions/abc123");
  assert.equal(sessionIdFromUrl("https://app.devin.ai/sessions/abc123"), "devin-abc123");
  assert.equal(sessionIdFromUrl("https://app.devin.ai/sessions/devin-abc123/"), "devin-abc123");
  assert.equal(sessionIdFromUrl("https://example.org/"), null);
});

test("starting a session is idempotent and reading one finds the pull request", async () => {
  const saved = { key: process.env.DEVIN_API_KEY, fetch: globalThis.fetch };
  const calls: { url: string; init?: RequestInit }[] = [];
  process.env.DEVIN_API_KEY = "apk_test";
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const body = String(url).endsWith("/sessions")
      ? { session_id: "devin-abc123", url: "https://app.devin.ai/sessions/abc123", is_new_session: true }
      : { session_id: "devin-abc123", status: "running", status_enum: "finished", pull_request: { url: "https://github.com/o/r/pull/9" } };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  try {
    const session = await startSession({ prompt: "Write an importer", title: "M6" });
    assert.deepEqual(session, { id: "devin-abc123", url: "https://app.devin.ai/sessions/abc123" });
    const sent = JSON.parse(String(calls[0].init?.body));
    assert.equal(sent.idempotent, true);
    assert.equal((calls[0].init?.headers as Record<string, string>).Authorization, "Bearer apk_test");

    const status = await getSession("devin-abc123");
    assert.equal(calls[1].url, "https://api.devin.ai/v1/sessions/devin-abc123");
    assert.deepEqual(status, { status: "running", statusEnum: "finished", pullRequestUrl: "https://github.com/o/r/pull/9" });
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.key === undefined) delete process.env.DEVIN_API_KEY;
    else process.env.DEVIN_API_KEY = saved.key;
  }
});

test("a Devin error is reported with its status", async () => {
  const saved = { key: process.env.DEVIN_API_KEY, fetch: globalThis.fetch };
  process.env.DEVIN_API_KEY = "apk_test";
  globalThis.fetch = (async () => new Response('{"detail":"Unauthorized"}', { status: 401 })) as typeof fetch;
  try {
    await assert.rejects(startSession({ prompt: "x", title: "y" }), /Devin 401/);
  } finally {
    globalThis.fetch = saved.fetch;
    if (saved.key === undefined) delete process.env.DEVIN_API_KEY;
    else process.env.DEVIN_API_KEY = saved.key;
  }
});
