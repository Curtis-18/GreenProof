import { after } from "next/server";
import { onboard, recordPullRequest } from "@/lib/onboarding";

// POST /api/onboarding with an optional JSON body { "pageId": "…" }.
// First call starts a Devin session for each new partner; later calls record its pull request.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { pageId?: unknown };
  const pageId = typeof body.pageId === "string" && body.pageId.trim() ? body.pageId.trim() : undefined;
  try {
    const partners = await onboard(pageId);
    for (const p of partners) {
      console.log(`Onboarding ${p.partner}: ${p.step}, Devin ${p.devinStatus ?? "starting"}, ${p.sessionUrl}`);
      // Devin's callback can arrive before its API reports the pull request: keep checking in the background.
      if (pageId && p.step === "checked" && !p.pullRequestUrl) {
        after(() =>
          recordPullRequest(pageId)
            .then((r) => console.log(`Onboarding ${p.partner}: pull request ${r?.pullRequestUrl ?? "not reported yet"}`))
            .catch((error) => console.error("Onboarding check failed:", error)),
        );
      }
    }
    return Response.json({ partners });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("Onboarding failed:", message);
    return Response.json({ error: message }, { status: 502 });
  }
}
