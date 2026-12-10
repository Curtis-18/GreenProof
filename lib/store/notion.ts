import { Client, collectPaginatedAPI, isFullPage } from "@notionhq/client";
import type { PageObjectResponse, QueryDataSourceParameters } from "@notionhq/client";
import { readPhoto } from "../scoring/uploads.ts";
import { CYCLING_FACTOR_NAME, VERIFIED_STATUSES } from "../types.ts";
import type { Action, ActionType, EmissionFactor, Group, GroupType, Stats, Status } from "../types.ts";
import type { Store } from "./index.ts";

type Props = PageObjectResponse["properties"];
type Filter = QueryDataSourceParameters["filter"];

let cached: Client | undefined;
const notion = () => (cached ??= new Client({ auth: process.env.NOTION_TOKEN, notionVersion: "2026-12-01" }));

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
};

// API version 2026-12-01 returns only the title unless the wanted properties are named.
const FIELDS = {
  NOTION_GROUPS_DS: [
    "Name", "Group code", "Type", "District", "Verified actions", "Trees verified", "Plastic collected",
    "kg CO2e avoided", "Funder report",
  ],
  NOTION_ACTIONS_DS: [
    "Action ID", "Group", "Action type", "Quantity", "Photo", "Latitude", "Longitude", "Captured at",
    "AI match score", "AI reason", "Duplicate flag", "Location score", "Confidence", "Status",
    "Venue check-in", "Emissions avoided (kg CO2e)",
  ],
  NOTION_FACTORS_DS: ["Name", "Value", "Unit", "Source", "Source year", "Assumption"],
};

const query = async (dataSource: keyof typeof FIELDS, filter?: Filter, fields = FIELDS[dataSource]) =>
  (
    await collectPaginatedAPI(notion().dataSources.query, {
      data_source_id: env(dataSource),
      filter_properties: fields,
      filter,
    })
  ).filter(isFullPage);

const num = (p: Props, key: string): number | null => {
  const v = p[key];
  if (v?.type === "number") return v.number;
  if (v?.type === "formula" && v.formula.type === "number") return v.formula.number;
  if (v?.type === "rollup" && v.rollup.type === "number") return v.rollup.number;
  return null;
};
const text = (p: Props, key: string) => {
  const v = p[key];
  const parts = v?.type === "title" ? v.title : v?.type === "rich_text" ? v.rich_text : [];
  return parts.map((t) => t.plain_text).join("");
};
const choice = (p: Props, key: string) => {
  const v = p[key];
  return v?.type === "select" ? (v.select?.name ?? "") : "";
};
const checked = (p: Props, key: string) => {
  const v = p[key];
  return v?.type === "checkbox" && v.checkbox;
};
const url = (p: Props, key: string) => {
  const v = p[key];
  return v?.type === "url" ? v.url : null;
};
const related = (p: Props, key: string) => {
  const v = p[key];
  return v?.type === "relation" ? (v.relation[0]?.id ?? "") : "";
};
const photo = (p: Props) => {
  const file = p.Photo?.type === "files" ? p.Photo.files[0] : undefined;
  if (!file) return "";
  return file.type === "external" ? file.external.url : file.type === "file" ? file.file.url : "";
};
const date = (p: Props, key: string) => {
  const v = p[key];
  return v?.type === "date" && v.date ? new Date(v.date.start).toISOString() : "";
};

const toGroup = ({ id, properties: p }: PageObjectResponse): Group => ({
  id,
  name: text(p, "Name"),
  code: text(p, "Group code"),
  type: choice(p, "Type") as GroupType,
  district: text(p, "District"),
  verifiedActions: num(p, "Verified actions") ?? 0,
  treesVerified: num(p, "Trees verified") ?? 0,
  plasticCollected: num(p, "Plastic collected") ?? 0,
  kgCo2eAvoided: num(p, "kg CO2e avoided") ?? 0,
  reportUrl: url(p, "Funder report"),
});

const toAction = ({ id, properties: p }: PageObjectResponse): Action => ({
  id,
  actionId: text(p, "Action ID"),
  groupId: related(p, "Group"),
  actionType: choice(p, "Action type") as ActionType,
  quantity: num(p, "Quantity") ?? 0,
  photoUrl: photo(p),
  latitude: num(p, "Latitude"),
  longitude: num(p, "Longitude"),
  capturedAt: date(p, "Captured at"),
  aiScore: num(p, "AI match score") ?? 0,
  aiReason: text(p, "AI reason"),
  duplicate: checked(p, "Duplicate flag"),
  locationScore: num(p, "Location score") ?? 0,
  confidence: num(p, "Confidence") ?? 0,
  status: choice(p, "Status") as Status,
  venueCheckIn: checked(p, "Venue check-in"),
  emissionsAvoidedKg: num(p, "Emissions avoided (kg CO2e)") ?? 0,
});

const toFactor = ({ id, properties: p }: PageObjectResponse): EmissionFactor => ({
  id,
  name: text(p, "Name"),
  value: num(p, "Value") ?? 0,
  unit: choice(p, "Unit"),
  sourceUrl: url(p, "Source") ?? "",
  sourceYear: num(p, "Source year") ?? 0,
  assumption: text(p, "Assumption"),
});

const rich = (content: string) => [{ text: { content: content.slice(0, 2000) } }];
const absolute = (path: string) => (path.startsWith("/") ? `${process.env.PUBLIC_BASE_URL ?? ""}${path}` : path);

const LOCAL_PHOTO = /^\/api\/actions\/photos\/([^/?#]+)$/;

// Photos taken through the app are uploaded into Notion, so reviewers see them inline and they do not
// depend on the laptop or the tunnel. Anything else, or a failed upload, is linked as an external URL.
const photoFiles = async (photoUrl: string) => {
  if (!photoUrl) return [];
  const name = LOCAL_PHOTO.exec(photoUrl)?.[1];
  const bytes = name ? await readPhoto(name) : null;
  if (name && bytes) {
    try {
      const upload = await notion().fileUploads.create({ mode: "single_part", filename: name, content_type: "image/jpeg" });
      await notion().fileUploads.send({
        file_upload_id: upload.id,
        file: { filename: name, data: new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }) },
      });
      return [{ name: "Photo", type: "file_upload" as const, file_upload: { id: upload.id } }];
    } catch (error) {
      console.error(`Photo upload to Notion failed, linking it instead: ${error instanceof Error ? error.message : error}`);
    }
  }
  return [{ name: "Photo", type: "external" as const, external: { url: absolute(photoUrl) } }];
};

// Action IDs are assigned by reading the highest existing one, so creations run one at a time.
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T>(fn: () => Promise<T>): Promise<T> => {
  const next = queue.then(fn, fn);
  queue = next.catch(() => {});
  return next;
};

const nextActionId = async () => {
  const numbers = (await query("NOTION_ACTIONS_DS", undefined, ["Action ID"])).map(
    (page) => Number(/^GP-(\d+)$/.exec(text(page.properties, "Action ID"))?.[1] ?? 0),
  );
  return `GP-${String(Math.max(0, ...numbers) + 1).padStart(4, "0")}`;
};

export const notionStore: Store = {
  async getGroupByCode(code) {
    const [page] = await query("NOTION_GROUPS_DS", {
      property: "Group code",
      rich_text: { equals: code.trim().toUpperCase() },
    });
    return page ? toGroup(page) : null;
  },

  // The photo goes up before the action takes its turn, so uploads do not hold up the numbering queue.
  createAction: async (action) => {
    const files = await photoFiles(action.photoUrl);
    return inTurn(async () => {
      const factor = action.actionType === "Cycled to TechX" ? await notionStore.getFactor(CYCLING_FACTOR_NAME) : null;
      const page = await notion().pages.create({
        parent: { type: "data_source_id", data_source_id: env("NOTION_ACTIONS_DS") },
        properties: {
          "Action ID": { title: rich(await nextActionId()) },
          Group: { relation: [{ id: action.groupId }] },
          "Action type": { select: { name: action.actionType } },
          Quantity: { number: action.quantity },
          Photo: { files },
          Latitude: { number: action.latitude },
          Longitude: { number: action.longitude },
          "Captured at": { date: { start: action.capturedAt } },
          "AI match score": { number: action.aiScore },
          "AI reason": { rich_text: rich(action.aiReason) },
          "Duplicate flag": { checkbox: action.duplicate },
          "Location score": { number: action.locationScore },
          Confidence: { number: action.confidence },
          Status: { select: { name: action.status } },
          "Venue check-in": { checkbox: action.venueCheckIn },
          "Emission factor": { relation: factor ? [{ id: factor.id }] : [] },
        },
      });
      const created = await notionStore.getAction(page.id);
      if (!created) throw new Error(`Action ${page.id} was created but could not be read back`);
      return created;
    });
  },

  async getAction(id) {
    try {
      const page = await notion().pages.retrieve({ page_id: id });
      return isFullPage(page) && !page.in_trash ? toAction(page) : null;
    } catch {
      return null;
    }
  },

  async listActions() {
    return (await query("NOTION_ACTIONS_DS")).map(toAction);
  },

  async getStats(): Promise<Stats> {
    const [groupPages, actionPages, factor] = await Promise.all([
      query("NOTION_GROUPS_DS"),
      query("NOTION_ACTIONS_DS", {
        or: VERIFIED_STATUSES.map((name) => ({ property: "Status", select: { equals: name } })),
      }),
      notionStore.getFactor(CYCLING_FACTOR_NAME),
    ]);
    const groups = groupPages.map(toGroup);
    const names = new Map(groups.map((g) => [g.id, g.name]));
    const sum = (key: "verifiedActions" | "treesVerified" | "plasticCollected" | "kgCo2eAvoided") =>
      groups.reduce((n, g) => n + g[key], 0);
    return {
      totals: {
        verifiedActions: sum("verifiedActions"),
        treesVerified: sum("treesVerified"),
        plasticCollected: sum("plasticCollected"),
        kgCo2eAvoided: sum("kgCo2eAvoided"),
      },
      leaderboard: groups
        .map(({ id, name, verifiedActions, treesVerified, plasticCollected, kgCo2eAvoided }) => ({
          groupId: id,
          name,
          verifiedActions,
          treesVerified,
          plasticCollected,
          kgCo2eAvoided,
        }))
        .sort((a, b) => b.verifiedActions - a.verifiedActions),
      mapPoints: actionPages.map(toAction).flatMap((a) =>
        a.latitude === null || a.longitude === null
          ? []
          : [
              {
                actionId: a.actionId,
                actionType: a.actionType,
                groupName: names.get(a.groupId) ?? "",
                latitude: a.latitude,
                longitude: a.longitude,
              },
            ],
      ),
      factor,
    };
  },

  async getFactor(name) {
    const [page] = await query("NOTION_FACTORS_DS", { property: "Name", title: { equals: name } });
    return page ? toFactor(page) : null;
  },
};
