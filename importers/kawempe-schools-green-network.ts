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

function detectDelimiter(text: string): "," | ";" {
  let inQuotes = false;
  let commas = 0;
  let semicolons = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          i++;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      commas++;
    } else if (ch === ";") {
      semicolons++;
    } else if (ch === "\r" || ch === "\n") {
      if (commas > 0 || semicolons > 0) break;
    }
  }

  return semicolons > commas ? ";" : ",";
}

function parseCsv(input: string): CsvRecord[] {
  const text = input.startsWith("\uFEFF") ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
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
    } else if (ch === delimiter) {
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
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(raw.trim());
  if (!match) return null;

  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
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

function parseCoordinates(
  rawLat: string,
  rawLng: string,
): { ok: true; latitude: number | null; longitude: number | null } | { ok: false; reason: string } {
  const latStr = rawLat.trim();
  const lngStr = rawLng.trim();

  if (latStr === "" && lngStr === "") {
    return { ok: true, latitude: null, longitude: null };
  }

  if (latStr === "" || lngStr === "") {
    return { ok: false, reason: `Incomplete GPS coordinates "${latStr}, ${lngStr}"` };
  }

  if (!NUMBER_RE.test(latStr) || !NUMBER_RE.test(lngStr)) {
    return { ok: false, reason: `Invalid GPS coordinates "${latStr}, ${lngStr}"` };
  }

  const latitude = Number.parseFloat(latStr);
  const longitude = Number.parseFloat(lngStr);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { ok: false, reason: `Invalid GPS coordinates "${latStr}, ${lngStr}"` };
  }

  if (!inUganda(latitude, longitude)) {
    return { ok: false, reason: `GPS coordinates "${latStr}, ${lngStr}" are outside Uganda` };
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

    const rawDate = col(fields, "date");
    const capturedAt = parseDate(rawDate);
    if (capturedAt === null) {
      reasons.push(`Invalid date "${rawDate}"`);
    }

    const rawTrees = col(fields, "trees");
    const quantity = parseQuantity(rawTrees);
    if (quantity === null) {
      reasons.push(`Trees "${rawTrees}" is not a positive whole number`);
    }

    const gps = parseCoordinates(col(fields, "latitude"), col(fields, "longitude"));
    if (!gps.ok) {
      reasons.push(gps.reason);
    }

    const site = col(fields, "school");
    if (site === "") {
      reasons.push("Missing school name");
    }

    const species = col(fields, "tree type");
    if (species === "") {
      reasons.push("Missing tree type");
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
