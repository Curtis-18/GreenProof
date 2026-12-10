import { createAction, getGroupByCode } from "@/lib/store";
import { MAX_PHOTO_BYTES, MAX_QUANTITY } from "@/lib/scoring/config";
import { normalizePhoto, recordHash, scoreSubmission } from "@/lib/scoring";
import { savePhoto } from "@/lib/scoring/uploads";
import { ACTION_TYPES, WHOLE_NUMBER_TYPES } from "@/lib/types";
import type { ActionType } from "@/lib/types";

const fail = (status: number, error: string) => Response.json({ error }, { status });

const field = (form: FormData, ...names: string[]) => {
  for (const name of names) {
    const value = form.get(name);
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
};

const coordinate = (raw: string | null, limit: number) => {
  if (raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) && Math.abs(n) <= limit ? n : undefined;
};

// POST /api/actions, multipart form: photo, groupCode, actionType, quantity, latitude, longitude, capturedAt, venueToken.
export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(400, "Send the action as a multipart form.");
  }

  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return fail(400, "A photo is required.");
  if (photo.size > MAX_PHOTO_BYTES) return fail(413, `The photo is larger than ${MAX_PHOTO_BYTES / 1024 / 1024} MB.`);

  const code = field(form, "groupCode", "group_code", "group");
  if (!code) return fail(400, "A group code is required.");

  const actionType = field(form, "actionType", "action_type");
  if (!ACTION_TYPES.includes(actionType as ActionType)) {
    return fail(400, `The action type must be one of: ${ACTION_TYPES.join(", ")}.`);
  }

  const quantity = Number(field(form, "quantity"));
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
    return fail(400, `The quantity must be a number above 0 and at most ${MAX_QUANTITY}.`);
  }
  if (WHOLE_NUMBER_TYPES.includes(actionType as ActionType) && !Number.isInteger(quantity)) {
    return fail(400, `The quantity for "${actionType}" must be a whole number.`);
  }

  const latitude = coordinate(field(form, "latitude", "lat"), 90);
  const longitude = coordinate(field(form, "longitude", "lng", "lon"), 180);
  if (latitude === undefined || longitude === undefined) return fail(400, "The latitude or longitude is not valid.");
  const position =
    latitude === null || longitude === null ? { latitude: null, longitude: null } : { latitude, longitude };

  const capturedRaw = field(form, "capturedAt", "captured_at");
  const capturedAt = capturedRaw ? new Date(capturedRaw) : new Date();
  if (Number.isNaN(capturedAt.getTime())) return fail(400, "capturedAt is not a valid date.");

  const group = await getGroupByCode(code);
  if (!group) return fail(404, `No group has the code ${code.toUpperCase()}.`);

  let jpeg: Buffer;
  try {
    jpeg = await normalizePhoto(Buffer.from(await photo.arrayBuffer()));
  } catch {
    return fail(400, "The photo could not be read as an image.");
  }

  const photoUrl = await savePhoto(jpeg);

  const scoring = await scoreSubmission({
    photo: jpeg,
    actionType: actionType as ActionType,
    ...position,
    venueToken: field(form, "venueToken", "venue_token", "venue"),
  });

  let action;
  try {
    action = await createAction({
      groupId: group.id,
      actionType: actionType as ActionType,
      quantity,
      photoUrl,
      ...position,
      capturedAt: capturedAt.toISOString(),
      aiScore: scoring.aiScore,
      aiReason: scoring.aiReason,
      duplicate: scoring.duplicate,
      locationScore: scoring.locationScore,
      confidence: scoring.confidence,
      status: scoring.status,
      venueCheckIn: scoring.venueCheckIn,
    });
  } catch (error) {
    console.error("createAction failed:", error);
    return fail(502, "The action was scored but could not be saved. Try again.");
  }

  await recordHash({ hash: scoring.hash, actionId: action.actionId, photoUrl }).catch((error) =>
    console.error("Saving the photo hash failed:", error),
  );

  return Response.json(
    {
      actionId: action.actionId,
      id: action.id,
      group: group.name,
      actionType: action.actionType,
      quantity: action.quantity,
      confidence: action.confidence,
      status: action.status,
      reason: action.aiReason,
      aiScore: action.aiScore,
      locationScore: action.locationScore,
      duplicate: action.duplicate,
      duplicateOf: scoring.duplicateOf,
      venueCheckIn: action.venueCheckIn,
      photoUrl,
    },
    { status: 201 },
  );
}
