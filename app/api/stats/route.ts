import { getCachedStats } from "@/lib/stats-cache";

export async function GET() {
  try {
    return Response.json(await getCachedStats());
  } catch (error) {
    console.error("stats failed", error);
    return Response.json({ error: "Stats are unavailable" }, { status: 502 });
  }
}
