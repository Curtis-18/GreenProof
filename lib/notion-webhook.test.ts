import assert from "node:assert/strict";
import { test } from "node:test";
import { signWebhookPayload } from "@notionhq/client";
import { readWebhook } from "./notion-webhook.ts";

const secret = "secret_test_token";
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const event = (type: string) =>
  bytes({
    id: "e1",
    timestamp: "2026-12-10T12:00:00.000Z",
    type,
    entity: { id: "page-1", type: "page" },
    data: { parent: { id: "ds-1", type: "data_source" }, updated_properties: ["Status"] },
  });

test("verification request returns the token, even before a secret exists", async () => {
  const outcome = await readWebhook({ body: bytes({ verification_token: "secret_abc" }), signature: null, secret: undefined });
  assert.deepEqual(outcome, { kind: "verification", token: "secret_abc" });
});

test("a correctly signed property update refreshes the stats", async () => {
  const body = event("page.properties_updated");
  const signature = await signWebhookPayload({ body, verificationToken: secret });
  const outcome = await readWebhook({ body, signature, secret });
  assert.deepEqual(outcome, { kind: "event", type: "page.properties_updated", entityId: "page-1", refreshStats: true });
});

test("a bad or missing signature is rejected with 401", async () => {
  const body = event("page.properties_updated");
  const wrong = await signWebhookPayload({ body, verificationToken: "another_token" });
  for (const signature of [wrong, null, "sha256=nothex"]) {
    const outcome = await readWebhook({ body, signature, secret });
    assert.equal(outcome.kind, "rejected");
    assert.equal(outcome.kind === "rejected" && outcome.status, 401);
  }
});

test("a body changed after signing is rejected", async () => {
  const signature = await signWebhookPayload({ body: event("page.properties_updated"), verificationToken: secret });
  const outcome = await readWebhook({ body: event("page.deleted"), signature, secret });
  assert.equal(outcome.kind === "rejected" && outcome.status, 401);
});

test("events arrive as 503 until the secret is saved, so Notion retries them", async () => {
  const body = event("page.properties_updated");
  const signature = await signWebhookPayload({ body, verificationToken: secret });
  const outcome = await readWebhook({ body, signature, secret: undefined });
  assert.equal(outcome.kind === "rejected" && outcome.status, 503);
});

test("comment events are accepted without refreshing the stats", async () => {
  const body = event("comment.created");
  const signature = await signWebhookPayload({ body, verificationToken: secret });
  const outcome = await readWebhook({ body, signature, secret });
  assert.equal(outcome.kind === "event" && outcome.refreshStats, false);
});

test("a body that is not JSON is rejected with 400", async () => {
  const outcome = await readWebhook({ body: new TextEncoder().encode("not json"), signature: null, secret });
  assert.equal(outcome.kind === "rejected" && outcome.status, 400);
});
