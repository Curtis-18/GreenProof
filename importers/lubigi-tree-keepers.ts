import { inUganda } from "../lib/scoring/location.ts";
import type { NewAction } from "../lib/types.ts";

export interface ImportedPlanting
  extends Pick<NewAction, "actionType" | "quantity" | "latitude" | "longitude" | "capturedAt"> {
  actionType: "Tree planted";
  site: string;
  species: string;
}

export interface RejectedRow {
  row: number;
  reason: string;
}

export interface ImportResult {
  actions: ImportedPlanting[];
  rejected: RejectedRow[];
}

interface CsvRecord {
  row: number;
  fields: string[];
}

function parseCsv(input: string): CsvRecord[] {
  const text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = "";
  let inQuotes = false;
  let line = 1;
  let recordStartLine = 1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\r") {
          if (text[i + 1] === "\n") i++;
          field += "\n";
          line++;
        } else if (ch === "\n") {
          field += "\n";
          line++;
        } else {
          field += ch;
        }
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === ",") {
      fields.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      fields.push(field);
      if (fields.some((cell) => cell.trim() !== "")) {
        records.push({ row: recordStartLine, fields });
      }
      fields = [];
      field = "";
      line++;
      recordStartLine = line;
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || fields.length > 0) {
    fields.push(field);
    if (fields.some((cell) => cell.trim() !== "")) {
      records.push({ row: recordStartLine, fields });
    }
  }

  return records;
}

function parseDate(raw: string): string | null {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw.trim());
  if (!match) return null;

  const day = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const year = Number.parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseQuantity(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

const NUMBER_RE = /^[+-]?\d+(?:\.\d+)?$/;

function parseGps(
  raw: string,
): { ok: true; latitude: number | null; longitude: number | null } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { ok: true, latitude: null, longitude: null };
  }

  const parts = trimmed.split(",");
  if (parts.length !== 2) {
    return { ok: false, reason: `Invalid GPS format "${trimmed}"` };
  }

  const latStr = parts[0].trim();
  const lngStr = parts[1].trim();
  if (!NUMBER_RE.test(latStr) || !NUMBER_RE.test(lngStr)) {
    return { ok: false, reason: `Invalid GPS coordinates "${trimmed}"` };
  }

  const latitude = Number.parseFloat(latStr);
  const longitude = Number.parseFloat(lngStr);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, reason: `Invalid GPS coordinates "${trimmed}"` };
  }

  if (!inUganda(latitude, longitude)) {
    return { ok: false, reason: `GPS coordinates "${trimmed}" are outside Uganda` };
  }

  return { ok: true, latitude, longitude };
}

export function importPlantings(csv: string): ImportResult {
  const records = parseCsv(csv);
  if (records.length === 0) {
    return { actions: [], rejected: [] };
  }

  const headerIndex = new Map<string, number>();
  records[0].fields.forEach((name, idx) => {
    headerIndex.set(name.trim().toLowerCase(), idx);
  });

  const col = (fields: string[], name: string): string => {
    const idx = headerIndex.get(name);
    return idx === undefined ? "" : (fields[idx] ?? "").trim();
  };

  const actions: ImportedPlanting[] = [];
  const rejected: RejectedRow[] = [];

  for (let i = 1; i < records.length; i++) {
    const { row, fields } = records[i];
    const reasons: string[] = [];

    const rawDate = col(fields, "date planted");
    const capturedAt = parseDate(rawDate);
    if (capturedAt === null) {
      reasons.push(`Invalid date "${rawDate}"`);
    }

    const rawSeedlings = col(fields, "seedlings");
    const quantity = parseQuantity(rawSeedlings);
    if (quantity === null) {
      reasons.push(`Seedlings "${rawSeedlings}" is not a positive whole number`);
    }

    const rawGps = col(fields, "gps");
    const gps = parseGps(rawGps);
    if (!gps.ok) {
      reasons.push(gps.reason);
    }

    const site = col(fields, "site");
    if (site === "") {
      reasons.push("Missing site name");
    }

    const species = col(fields, "species");
    if (species === "") {
      reasons.push("Missing species");
    }

    if (reasons.length > 0 || capturedAt === null || quantity === null || !gps.ok) {
      rejected.push({ row, reason: reasons.join("; ") });
      continue;
    }

    actions.push({
      actionType: "Tree planted",
      quantity,
      latitude: gps.latitude,
      longitude: gps.longitude,
      capturedAt,
      site,
      species,
    });
  }

  return { actions, rejected };
}
