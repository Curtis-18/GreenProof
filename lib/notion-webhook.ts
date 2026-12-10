import { verifyWebhookSignature } from "@notionhq/client";

// Decides what to do with one delivery to POST /api/notion/webhook.
// Kept free of `@/` imports so `node --test` can run it directly.

export type WebhookOutcome =
  | { kind: "verification"; token: string }
  | { kind: "rejected"; status: 400 | 401 | 503; message: string }
  | { kind: "event"; type: string; entityId: string | null; refreshStats: boolean };

// Totals come from Actions, Groups and Emission factors, and the cache only lives
// 5 seconds, so any change to a page the integration can see refreshes it.
const STATS_EVENTS = new Set([
  "page.created",
  "page.properties_updated",
  "page.deleted",
  "page.undeleted",
  "page.moved",
]);

type Payload = { verification_token?: unknown; type?: unknown; entity?: { id?: unknown } };

export const readWebhook = async ({
  body,
  signature,
  secret,
}: {
  body: Uint8Array;
  signature: string | null;
  secret: string | undefined;
}): Promise<WebhookOutcome> => {
  let payload: Payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(body));
  } catch {
    return { kind: "rejected", status: 400, message: "The body is not JSON." };
  }
  if (!payload || typeof payload !== "object") {
    return { kind: "rejected", status: 400, message: "The body is not a JSON object." };
  }

  // Sent once when the subscription is created, before any secret exists.
  if (typeof payload.verification_token === "string") {
    return { kind: "verification", token: payload.verification_token };
  }

  // 503 rather than 401 so Notion retries once the secret is saved and the app restarted.
  if (!secret) return { kind: "rejected", status: 503, message: "NOTION_WEBHOOK_SECRET is not set yet." };

  // The signature covers the raw bytes, so check them before trusting the parsed copy.
  if (!(await verifyWebhookSignature({ body, signature, verificationToken: secret }))) {
    return { kind: "rejected", status: 401, message: "The X-Notion-Signature header does not match." };
  }

  const type = typeof payload.type === "string" ? payload.type : "unknown";
  const entityId = typeof payload.entity?.id === "string" ? payload.entity.id : null;
  return { kind: "event", type, entityId, refreshStats: STATS_EVENTS.has(type) };
};
