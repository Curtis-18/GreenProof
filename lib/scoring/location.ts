import type { ActionType } from "../types.ts";
import { UGANDA_BOUNDS, VENUE_RADIUS_KM, VENUES } from "./config.ts";

export interface Position {
  latitude: number | null;
  longitude: number | null;
}

const EARTH_RADIUS_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

export const distanceKm = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
};

export const inUganda = (lat: number, lng: number) =>
  lat >= UGANDA_BOUNDS.minLat && lat <= UGANDA_BOUNDS.maxLat && lng >= UGANDA_BOUNDS.minLng && lng <= UGANDA_BOUNDS.maxLng;

export const nearVenue = (lat: number, lng: number) =>
  VENUES.some((v) => distanceKm(lat, lng, v.latitude, v.longitude) <= VENUE_RADIUS_KM);

// 0 with no GPS or outside Uganda, otherwise 1. Cycling also needs to be near a venue.
export const locationScore = ({ latitude, longitude }: Position, actionType: ActionType): 0 | 1 => {
  if (latitude === null || longitude === null) return 0;
  if (!inUganda(latitude, longitude)) return 0;
  if (actionType === "Cycled to TechX" && !nearVenue(latitude, longitude)) return 0;
  return 1;
};
