import { readWebhook } from "@/lib/notion-webhook";
import { clearStatsCache } from "@/lib/stats-cache";

export async function POST(request: Request) {
  const outcome = await readWebhook({
    body: new Uint8Array(await request.arrayBuffer()),
    signature: request.headers.get("x-notion-signature"),
    secret: process.env.NOTION_WEBHOOK_SECRET,
  });

  switch (outcome.kind) {
    case "verification":
      console.log(`Notion webhook verification token: ${outcome.token}`);
      console.log(
        "Paste it under Webhooks > Verify in the Notion integration settings, " +
          "save it as NOTION_WEBHOOK_SECRET in .env.local and restart the app.",
      );
      return Response.json({ ok: true });

    case "rejected":
      console.warn(`Notion webhook rejected (${outcome.status}): ${outcome.message}`);
      return Response.json({ error: outcome.message }, { status: outcome.status });

    case "event":
      if (outcome.refreshStats) clearStatsCache();
      console.log(
        `Notion ${outcome.type} for ${outcome.entityId ?? "unknown entity"}` +
          (outcome.refreshStats ? ", stats cache cleared" : ""),
      );
      return Response.json({ ok: true });
  }
}
