import { generateReport, ReportError } from "@/lib/report";

// POST /api/reports/TECHX (or the group's Notion page ID) builds the group's funder report in Notion.
export async function POST(_request: Request, { params }: { params: Promise<{ groupId: string }> }) {
  const { groupId } = await params;
  const ref = decodeURIComponent(groupId);
  try {
    const report = await generateReport(ref);
    if (!report) return Response.json({ error: `No group has the code or ID ${ref}.` }, { status: 404 });
    console.log(`Funder report for ${report.group}: ${report.verifiedActions} actions, ${report.photos} photos`);
    return Response.json(report, { status: 201 });
  } catch (error) {
    if (error instanceof ReportError) return Response.json({ error: error.message }, { status: error.status });
    console.error("Funder report failed", error);
    return Response.json({ error: "Notion did not accept the report. Check the server log." }, { status: 502 });
  }
}
