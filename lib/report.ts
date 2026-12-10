import { Client, collectPaginatedAPI, isFullPage } from "@notionhq/client";
import type { BlockObjectRequest, RichTextItemRequest } from "@notionhq/client";
import { AUTO_VERIFY_THRESHOLD, VENUE_RADIUS_KM, WEIGHTS } from "./scoring/config.ts";
import { readPhoto } from "./scoring/uploads.ts";
import { getFactor, getGroupByCode, listActions } from "./store/index.ts";
import { ACTION_TYPES, CYCLING_FACTOR_NAME, VERIFIED_STATUSES } from "./types.ts";
import type { Action, ActionType, EmissionFactor, Group } from "./types.ts";

// M5: builds a funder report page in Notion for one group from its verified actions.
// Photos are uploaded into Notion, so the report does not depend on the laptop or the tunnel.

export class ReportError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface ReportInput {
  group: Group;
  actions: Action[];
  factor: EmissionFactor | null;
  generatedAt: Date;
  // Notion file upload ID per action ID, for the photos that could be uploaded.
  photos: ReadonlyMap<string, string>;
}

// ---------- Blocks (pure, tested) ----------

type Style = { bold?: boolean; italic?: boolean; color?: "gray"; link?: string };

const t = (content: string, style: Style = {}): RichTextItemRequest => ({
  type: "text",
  text: { content: content.slice(0, 2000), link: style.link ? { url: style.link } : null },
  annotations: { bold: !!style.bold, italic: !!style.italic, color: style.color ?? "default" },
});

// The block types allowed inside a column (one level of children less than BlockObjectRequest).
type ColumnList = Extract<BlockObjectRequest, { column_list: unknown }>["column_list"];
type ColumnChild = ColumnList["children"][number]["column"]["children"][number];

const paragraph = (...rich: RichTextItemRequest[]) => ({ paragraph: { rich_text: rich } }) satisfies ColumnChild;
const heading = (text: string): BlockObjectRequest => ({ heading_2: { rich_text: [t(text)] } });
const bullet = (...rich: RichTextItemRequest[]): BlockObjectRequest => ({ bulleted_list_item: { rich_text: rich } });

const number = (n: number, digits = 1) => n.toLocaleString("en-GB", { maximumFractionDigits: digits });
const plural = (n: number, one: string, many: string) => `${number(n)} ${n === 1 ? one : many}`;

const QUANTITY: Record<ActionType, (n: number) => string> = {
  "Tree planted": (n) => plural(n, "tree", "trees"),
  "Cycled to TechX": (n) => `${number(n)} km`,
  "Plastic collected": (n) => plural(n, "plastic item", "plastic items"),
};

const TOTAL: Record<ActionType, (n: number) => string> = {
  "Tree planted": (n) => plural(n, "tree planted", "trees planted"),
  "Cycled to TechX": (n) => `${number(n)} km cycled`,
  "Plastic collected": (n) => plural(n, "plastic item collected", "plastic items collected"),
};

export const quantityText = (action: Pick<Action, "actionType" | "quantity">) => QUANTITY[action.actionType](action.quantity);

const kampala = (date: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kampala", ...options }).format(date);

const mapLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
const notionLink = (pageId: string) => `https://www.notion.so/${pageId.replace(/-/g, "")}`;

const coordinates = (action: Action): RichTextItemRequest =>
  action.latitude === null || action.longitude === null
    ? t("No GPS", { color: "gray" })
    : t(`${action.latitude.toFixed(5)}, ${action.longitude.toFixed(5)}`, {
        link: mapLink(action.latitude, action.longitude),
      });

export const reportTitle = (group: Pick<Group, "name">) => `Funder report · ${group.name}`;

// Notion allows 100 rows per request, so a table is split after 99 actions plus the header.
const TABLE_ROWS = 99;

const actionTables = (actions: Action[]): BlockObjectRequest[] => {
  const header = ["Action", "Type", "Quantity", "kg CO2e", "Coordinates", "Confidence", "Status"];
  const tables: BlockObjectRequest[] = [];
  for (let i = 0; i < actions.length; i += TABLE_ROWS) {
    const rows = actions.slice(i, i + TABLE_ROWS).map((a) => [
      [t(a.actionId, { link: notionLink(a.id) })],
      [t(a.actionType)],
      [t(quantityText(a))],
      [t(a.emissionsAvoidedKg > 0 ? number(a.emissionsAvoidedKg, 2) : "–")],
      [coordinates(a)],
      [t(`${a.confidence} %`)],
      [t(a.status)],
    ]);
    tables.push({
      table: {
        table_width: header.length,
        has_column_header: true,
        children: [header.map((h) => [t(h, { bold: true })]), ...rows].map((cells) => ({ table_row: { cells } })),
      },
    });
  }
  return tables;
};

const caption = (a: Action): RichTextItemRequest[] => [
  t(`${a.actionId} · `, { bold: true }),
  t(`${a.actionType} · ${quantityText(a)} · confidence ${a.confidence} %`),
  ...(a.capturedAt ? [t(` · ${kampala(new Date(a.capturedAt), { dateStyle: "medium", timeStyle: "short" })}`)] : []),
  t(" · "),
  coordinates(a),
];

// Three photos per row; a short row is padded with empty columns so every photo has the same width.
const PHOTOS_PER_ROW = 3;

const photoGrid = (actions: Action[], photos: ReadonlyMap<string, string>): BlockObjectRequest[] => {
  const cell = (a: Action): ColumnChild =>
    photos.has(a.actionId)
      ? { image: { type: "file_upload" as const, file_upload: { id: photos.get(a.actionId)! }, caption: caption(a) } }
      : paragraph(...caption(a), t(" · photo unavailable", { italic: true, color: "gray" }));
  const rows: BlockObjectRequest[] = [];
  for (let i = 0; i < actions.length; i += PHOTOS_PER_ROW) {
    const columns = actions.slice(i, i + PHOTOS_PER_ROW).map((a) => [cell(a)]);
    while (columns.length < PHOTOS_PER_ROW) columns.push([paragraph()]);
    rows.push({ column_list: { children: columns.map((children) => ({ column: { children } })) } });
  }
  return rows;
};

export const reportBlocks = ({ group, actions, factor, generatedAt, photos }: ReportInput): BlockObjectRequest[] => {
  // One total per action type the group has verified, e.g. "3 trees planted".
  const totals = ACTION_TYPES.flatMap((type) => {
    const sum = actions.filter((a) => a.actionType === type).reduce((n, a) => n + a.quantity, 0);
    return sum > 0 ? [t("   ·   "), t(TOTAL[type](sum), { bold: true })] : [];
  });
  const kg = actions.reduce((n, a) => n + a.emissionsAvoidedKg, 0);
  const when = kampala(generatedAt, { dateStyle: "long", timeStyle: "short" });

  const blocks: BlockObjectRequest[] = [
    paragraph(
      t(`${group.type} group${group.district ? ` in ${group.district}` : ""} · group code ${group.code}`, {
        color: "gray",
      }),
    ),
    paragraph(t(`Generated on ${when} (Kampala time) from verified actions only.`, { color: "gray" })),
    heading("Verified totals"),
    {
      callout: {
        icon: { type: "emoji", emoji: "🌱" },
        color: "green_background",
        rich_text: [
          t(plural(actions.length, "verified action", "verified actions"), { bold: true }),
          ...totals,
          t("   ·   "),
          t(`${number(kg, 2)} kg CO2e avoided`, { bold: true }),
        ],
      },
    },
    heading("Verified actions"),
  ];

  if (actions.length === 0) {
    blocks.push(paragraph(t("This group has no verified actions yet.", { italic: true })));
  } else {
    blocks.push(...actionTables(actions), heading("Photo evidence"), ...photoGrid(actions, photos));
  }

  blocks.push(heading("Emission factor"));
  if (factor) {
    blocks.push(
      paragraph(t(`${factor.name}: `, { bold: true }), t(`${factor.value} kg CO2e per ${factor.unit}`)),
      paragraph(
        t("Source: "),
        factor.sourceUrl ? t(factor.sourceUrl, { link: factor.sourceUrl }) : t("not recorded"),
        ...(factor.sourceYear ? [t(` (${factor.sourceYear})`)] : []),
      ),
      { quote: { rich_text: [t(factor.assumption || "No assumption is recorded for this factor.")] } },
      paragraph(t("Only cycling trips carry an emission factor; trees and plastic are reported as counts.", { color: "gray" })),
    );
  } else {
    blocks.push(paragraph(t("No emission factor is set, so no CO2e is claimed.", { italic: true })));
  }

  blocks.push(
    heading("How these actions were verified"),
    bullet(
      t(`An AI vision model checks that each photo shows the claimed action (${Math.round(WEIGHTS.ai * 100)} % of the score).`),
    ),
    bullet(
      t(
        `The phone's GPS at the moment of the photo counts for ${Math.round(WEIGHTS.location * 100)} %: ` +
          `inside Uganda for trees and plastic, within ${VENUE_RADIUS_KM} km of the venue for cycling.`,
      ),
    ),
    bullet(
      t(`Actions scoring ${AUTO_VERIFY_THRESHOLD} % or more are auto-verified; the rest are approved by a reviewer in Notion. `),
      t("Reused photos and cycling trips without a venue QR check-in always go to a reviewer."),
    ),
    bullet(t("Rejected actions and actions still waiting for review are left out of this report.")),
  );
  return blocks;
};

// ---------- Notion I/O ----------

let cached: Client | undefined;
const notion = () => (cached ??= new Client({ auth: process.env.NOTION_TOKEN, notionVersion: "2026-12-01" }));

const NOTION_ID = /^[0-9a-f]{32}$/i;

// The route takes either a group code (TECHX) or the group's Notion page ID.
const findGroup = async (ref: string) => {
  const bare = ref.replace(/-/g, "");
  if (!NOTION_ID.test(bare)) return getGroupByCode(ref);
  const page = await notion()
    .pages.retrieve({ page_id: bare })
    .catch(() => null);
  if (!page || !isFullPage(page) || page.in_trash) return null;
  const code = page.properties["Group code"];
  const value = code?.type === "rich_text" ? code.rich_text.map((r) => r.plain_text).join("") : "";
  return value ? getGroupByCode(value) : null;
};

const PHOTO_PATH = /\/api\/actions\/photos\/([^/?#]+)$/;

const photoBytes = async (photoUrl: string) => {
  const local = PHOTO_PATH.exec(photoUrl)?.[1];
  const saved = local ? await readPhoto(local) : null;
  if (saved) return saved;
  if (!/^https?:\/\//.test(photoUrl)) return null;
  // Taken on another machine: fetch it, telling ngrok this is not a browser.
  const res = await fetch(photoUrl, {
    headers: { "ngrok-skip-browser-warning": "1" },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res?.ok || !res.headers.get("content-type")?.startsWith("image/")) return null;
  return Buffer.from(await res.arrayBuffer());
};

const uploadPhoto = async (action: Action) => {
  const bytes = await photoBytes(action.photoUrl);
  if (!bytes) return null;
  const filename = `${action.actionId}.jpg`;
  const upload = await notion().fileUploads.create({ mode: "single_part", filename, content_type: "image/jpeg" });
  await notion().fileUploads.send({
    file_upload_id: upload.id,
    file: { filename, data: new Blob([new Uint8Array(bytes)], { type: "image/jpeg" }) },
  });
  return upload.id;
};

// Notion averages three requests a second, so photos go up three at a time.
const uploadPhotos = async (actions: Action[]) => {
  const photos = new Map<string, string>();
  const queue = [...actions];
  const worker = async () => {
    for (let a = queue.shift(); a; a = queue.shift()) {
      const id = await uploadPhoto(a).catch((error) => {
        console.error(`Report photo for ${a.actionId} failed: ${error instanceof Error ? error.message : error}`);
        return null;
      });
      if (id) photos.set(a.actionId, id);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return photos;
};

const appendInChunks = async (parentId: string, blocks: BlockObjectRequest[]) => {
  for (let i = 0; i < blocks.length; i += 100) {
    await notion().blocks.children.append({ block_id: parentId, children: blocks.slice(i, i + 100) });
  }
};

// Earlier reports for the same group are moved to the trash once the new one exists.
const trashOldReports = async (reportsPage: string, title: string, keep: string) => {
  const children = await collectPaginatedAPI(notion().blocks.children.list, { block_id: reportsPage });
  const old = children.filter(
    (b) => "type" in b && b.type === "child_page" && b.child_page.title === title && b.id !== keep,
  );
  for (const page of old) await notion().pages.update({ page_id: page.id, in_trash: true });
  return old.length;
};

export interface Report {
  group: string;
  url: string;
  pageId: string;
  verifiedActions: number;
  photos: number;
  replaced: number;
}

const running = new Map<string, Promise<Report | null>>();

// Returns null when no group matches. A second request for the same group waits for the first.
export const generateReport = (ref: string): Promise<Report | null> => {
  const key = ref.trim().toUpperCase();
  const existing = running.get(key);
  if (existing) return existing;
  const job = build(ref.trim()).finally(() => running.delete(key));
  running.set(key, job);
  return job;
};

const build = async (ref: string): Promise<Report | null> => {
  if (process.env.STORE !== "notion") throw new ReportError(503, "Funder reports need STORE=notion.");
  const reportsPage = process.env.NOTION_REPORTS_PAGE;
  if (!reportsPage) throw new ReportError(503, "NOTION_REPORTS_PAGE is not set. See .env.example.");

  const group = await findGroup(ref);
  if (!group) return null;

  const [all, factor] = await Promise.all([listActions(), getFactor(CYCLING_FACTOR_NAME)]);
  const actions = all
    .filter((a) => a.groupId === group.id && VERIFIED_STATUSES.includes(a.status))
    .sort((a, b) => a.actionId.localeCompare(b.actionId));
  const photos = await uploadPhotos(actions);
  const blocks = reportBlocks({ group, actions, factor, generatedAt: new Date(), photos });

  const title = reportTitle(group);
  const page = await notion().pages.create({
    parent: { page_id: reportsPage },
    icon: { type: "emoji", emoji: "📄" },
    properties: { title: { title: [t(title)] } },
  });
  await appendInChunks(page.id, blocks);
  const url = "url" in page ? page.url : notionLink(page.id);

  const replaced = await trashOldReports(reportsPage, title, page.id);
  await notion().pages.update({ page_id: group.id, properties: { "Funder report": { url } } });

  return { group: group.name, url, pageId: page.id, verifiedActions: actions.length, photos: photos.size, replaced };
};
