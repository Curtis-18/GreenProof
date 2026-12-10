import { getGroupByCode } from "@/lib/store";

// GET /api/actions/group?code=TECHX: lets the phone app check a group code before the photo is taken.
export async function GET(request: Request) {
  const code = new URL(request.url).searchParams.get("code")?.trim();
  if (!code) return Response.json({ error: "Enter your group code." }, { status: 400 });
  const group = await getGroupByCode(code);
  if (!group) return Response.json({ error: `No group has the code ${code.toUpperCase()}.` }, { status: 404 });
  return Response.json({ code: group.code, name: group.name });
}
