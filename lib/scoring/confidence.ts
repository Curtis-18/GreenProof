import type { ActionType, Status } from "../types.ts";
import { AUTO_VERIFY_THRESHOLD, WEIGHTS } from "./config.ts";

export interface Checks {
  actionType: ActionType;
  aiScore: number; // 0 to 1
  locationScore: number; // 0 to 1
  duplicate: boolean;
  venueCheckIn: boolean;
}

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0);

// 100 × (0.6 × AI + 0.4 × location), rounded to a whole number.
export const confidence = (aiScore: number, locationScore: number) =>
  Math.round(100 * (WEIGHTS.ai * clamp01(aiScore) + WEIGHTS.location * clamp01(locationScore)));

// A duplicate, or cycling without the venue token, goes to review whatever the score.
export const forcedReview = ({ actionType, duplicate, venueCheckIn }: Checks) =>
  duplicate || (actionType === "Cycled to TechX" && !venueCheckIn);

export const decide = (checks: Checks): { confidence: number; status: Status } => {
  const score = confidence(checks.aiScore, checks.locationScore);
  const status: Status = !forcedReview(checks) && score >= AUTO_VERIFY_THRESHOLD ? "Auto-verified" : "Needs review";
  return { confidence: score, status };
};
