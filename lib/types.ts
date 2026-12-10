export const ACTION_TYPES = ["Tree planted", "Cycled to TechX", "Plastic collected"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

// Actions counted in whole units (trees, plastic items). Cycling is in km and may have decimals.
export const WHOLE_NUMBER_TYPES: readonly ActionType[] = ["Tree planted", "Plastic collected"];

export const STATUSES = ["Auto-verified", "Needs review", "Approved", "Rejected"] as const;
export type Status = (typeof STATUSES)[number];

export const VERIFIED_STATUSES: readonly Status[] = ["Auto-verified", "Approved"];

export const GROUP_TYPES = ["NGO", "School", "Church", "Community", "Event"] as const;
export type GroupType = (typeof GROUP_TYPES)[number];

export interface Group {
  id: string;
  name: string;
  code: string;
  type: GroupType;
  district: string;
  verifiedActions: number;
  treesVerified: number;
  plasticCollected: number;
  kgCo2eAvoided: number;
  reportUrl: string | null;
}

export interface NewAction {
  groupId: string;
  actionType: ActionType;
  quantity: number;
  photoUrl: string;
  latitude: number | null;
  longitude: number | null;
  capturedAt: string;
  aiScore: number;
  aiReason: string;
  duplicate: boolean;
  locationScore: number;
  confidence: number;
  status: Status;
  venueCheckIn: boolean;
}

export interface Action extends NewAction {
  id: string;
  actionId: string;
  emissionsAvoidedKg: number;
}

export interface EmissionFactor {
  id: string;
  name: string;
  value: number;
  unit: string;
  sourceUrl: string;
  sourceYear: number;
  assumption: string;
}

export interface LeaderboardRow {
  groupId: string;
  name: string;
  verifiedActions: number;
  treesVerified: number;
  plasticCollected: number;
  kgCo2eAvoided: number;
}

export interface MapPoint {
  actionId: string;
  actionType: ActionType;
  groupName: string;
  latitude: number;
  longitude: number;
}

export interface Stats {
  totals: { verifiedActions: number; treesVerified: number; plasticCollected: number; kgCo2eAvoided: number };
  leaderboard: LeaderboardRow[];
  mapPoints: MapPoint[];
  factor: EmissionFactor | null;
}

export const CYCLING_FACTOR_NAME = "Average car, per km";
