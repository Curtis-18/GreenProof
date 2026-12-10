import type { ActionType, Status } from "../types.ts";
import { decide } from "./confidence.ts";
import { findDuplicate } from "./duplicates.ts";
import { locationScore } from "./location.ts";
import { phash } from "./photo.ts";
import { checkPhoto } from "./vision.ts";

export { recordHash } from "./duplicates.ts";
export { normalizePhoto } from "./photo.ts";

export interface Submission {
  photo: Buffer; // already normalised to JPEG
  actionType: ActionType;
  latitude: number | null;
  longitude: number | null;
  venueToken: string | null;
}

export interface Scoring {
  aiScore: number;
  aiReason: string;
  duplicate: boolean;
  duplicateOf: string | null; // Action ID of the earlier photo
  locationScore: number;
  venueCheckIn: boolean;
  confidence: number;
  status: Status;
  hash: string;
}

export const venueCheckIn = (token: string | null) => {
  const expected = process.env.VENUE_QR_TOKEN;
  return Boolean(expected && token && token.trim() === expected);
};

// Runs the photo, duplicate and location checks and combines them (build plan, ticket M1).
export const scoreSubmission = async (s: Submission): Promise<Scoring> => {
  const [photoCheck, hash] = await Promise.all([checkPhoto(s.photo, s.actionType), phash(s.photo)]);

  // A broken hash database must not lose the submission on stage: log it and carry on without the flag.
  const match = await findDuplicate(hash).catch((error) => {
    console.error("Duplicate check failed:", error);
    return null;
  });

  const checks = {
    actionType: s.actionType,
    aiScore: photoCheck.score,
    locationScore: locationScore(s, s.actionType),
    duplicate: match !== null,
    venueCheckIn: venueCheckIn(s.venueToken),
  };
  return {
    ...checks,
    ...decide(checks),
    aiReason: photoCheck.reason,
    duplicateOf: match?.actionId ?? null,
    hash,
  };
};
