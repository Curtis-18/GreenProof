import { readPhoto } from "@/lib/scoring/uploads";

// GET /api/actions/photos/[file]: serves an uploaded photo. Notion and the funder report link here.
export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const photo = await readPhoto((await params).file);
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo), {
    headers: {
      "Content-Type": "image/jpeg",
      // File names are random UUIDs and never reused, so the bytes behind a URL never change.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
