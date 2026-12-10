import { Client, collectPaginatedAPI, isFullPage } from "@notionhq/client";
import type { PageObjectResponse } from "@notionhq/client";
import { getSession, sessionIdFromUrl, startSession } from "./devin.ts";

// M6: a "New partners" page in Notion becomes a Devin session that writes an importer for the
// partner's spreadsheet. The first call starts the session; later calls pick up the pull request.

export const PARTNER_STATUS = { new: "New", working: "Devin working", pr: "PR open" } as const;

const FIELDS = ["Name", "Description of existing records", "Sample file", "Status", "Devin session", "Pull request"];
const SAMPLE_LIMIT = 20_000; // Devin's prompt limit is 30,000 characters

export interface Partner {
  id: string;
  name: string;
  description: string;
  sample: { name: string; url: string } | null;
  status: string;
  sessionUrl: string | null;
  pullRequestUrl: string | null;
}

export interface OnboardingResult {
  partner: string;
  pageId: string;
  step: "started" | "checked";
  sessionUrl: string;
  devinStatus: string | null;
  pullRequestUrl: string | null;
}

export const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "partner";

export const importerPrompt = ({
  partner,
  sampleName,
  sample,
  repo,
  callbackUrl,
  pageId,
}: {
  partner: Pick<Partner, "name" | "description">;
  sampleName: string;
  sample: string;
  repo: string;
  // When set, Devin calls it after opening the pull request so Notion links it at once.
  callbackUrl?: string | null;
  pageId?: string;
}) => {
  const slug = slugify(partner.name);
  const rows = sample.trim().split(/\r?\n/).length - 1;
  const file = sampleName.replace(/[^A-Za-z0-9._-]+/g, "-");
  const callback =
    callbackUrl && pageId
      ? `\n- When the pull request is open, run this once so the partner's Notion page links it: curl -s -X POST ${callbackUrl} -H "Content-Type: application/json" -d '{"pageId":"${pageId}"}'`
      : "";
  return `You are working in the GitHub repository ${repo}, the GreenProof app (Next.js 16, pnpm). Read AGENTS.md and lib/types.ts first.

A new partner wants to bring its past records into GreenProof.
Partner: ${partner.name}
How they describe their records: ${partner.description || "(no description given)"}

Their sample file ${sampleName} (${rows} rows) is below between the lines. Save it unchanged as samples/${file} if that file is not in the repository yet.
-----
${sample.trim()}
-----

Task: write an importer for this file format.
- Put it in importers/${slug}.ts and export importPlantings(csv: string): { actions: ImportedPlanting[]; rejected: { row: number; reason: string }[] }.
- An ImportedPlanting holds the NewAction fields from lib/types.ts that make sense for a past planting: actionType "Tree planted", quantity (number of trees), latitude and longitude (null when missing), capturedAt (ISO 8601 date), plus the original site name and species.
- Look at any importers already in importers/ and follow their style. Parse the file properly: the separator may be a comma or a semicolon, and quoted fields may contain it. Do not guess: reject a row, with a reason, when the tree count is not a whole number, the date does not exist, or the coordinates are outside Uganda. A row without GPS is still imported, with null coordinates.
- No new dependencies. Use relative imports with the .ts extension and import type for types, because node --test runs these files directly.
- Add importers/${slug}.test.ts using node:test that runs the sample file: the number of imported and rejected rows, one imported row checked field by field, and the reason for each rejected row. Make sure the test script in package.json includes "importers/**/*.test.ts" so pnpm test runs it.
- The importer only parses: it must not write to Notion or call the GreenProof API.
- Run pnpm lint and pnpm test. Then push a branch named m6-importer-${slug} and open a pull request against main titled "M6: importer for ${partner.name} plantings". In its description, list how each column maps to a GreenProof field and which rows are rejected and why.${callback}`;
};

// ---------- Notion ----------

let cached: Client | undefined;
const notion = () => (cached ??= new Client({ auth: process.env.NOTION_TOKEN, notionVersion: "2026-12-01" }));

const partnersSource = () => {
  const id = process.env.NOTION_PARTNERS_DS;
  if (!id) throw new Error("NOTION_PARTNERS_DS is not set. See .env.example.");
  return id;
};

type Props = PageObjectResponse["properties"];
const plain = (p: Props, key: string) => {
  const v = p[key];
  const parts = v?.type === "title" ? v.title : v?.type === "rich_text" ? v.rich_text : [];
  return parts.map((t) => t.plain_text).join("");
};
const link = (p: Props, key: string) => {
  const v = p[key];
  return v?.type === "url" ? v.url : null;
};

export const toPartner = ({ id, properties: p }: PageObjectResponse): Partner => {
  const files = p["Sample file"];
  const file = files?.type === "files" ? files.files[0] : undefined;
  const url = file?.type === "file" ? file.file.url : file?.type === "external" ? file.external.url : null;
  const status = p.Status;
  return {
    id,
    name: plain(p, "Name"),
    description: plain(p, "Description of existing records"),
    sample: file && url ? { name: file.name, url } : null,
    status: status?.type === "select" ? (status.select?.name ?? "") : "",
    sessionUrl: link(p, "Devin session"),
    pullRequestUrl: link(p, "Pull request"),
  };
};

const readSample = async (url: string) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`The sample file could not be downloaded (${res.status}).`);
  const text = await res.text();
  if (text.length > SAMPLE_LIMIT) throw new Error("The sample file is too long for one Devin prompt; attach about 20 rows.");
  return text;
};

// Devin reports back here once its pull request is open (only when the app has a public HTTPS address).
const callbackUrl = () => {
  const base = process.env.PUBLIC_BASE_URL?.replace(/\/$/, "");
  return base?.startsWith("https://") ? `${base}/api/onboarding` : null;
};

const sameId = (a: string | undefined, b: string | undefined) =>
  !!a && !!b && a.replace(/-/g, "") === b.replace(/-/g, "");

const update = (pageId: string, properties: Record<string, unknown>) =>
  notion().pages.update({ page_id: pageId, properties: properties as never });

const advance = async (partner: Partner): Promise<OnboardingResult> => {
  if (!partner.sessionUrl) {
    if (!partner.sample) throw new Error(`${partner.name} has no sample file attached.`);
    const prompt = importerPrompt({
      partner,
      sampleName: partner.sample.name,
      sample: await readSample(partner.sample.url),
      repo: process.env.GITHUB_REPO || "Curtis-18/GreenProof",
      callbackUrl: callbackUrl(),
      pageId: partner.id,
    });
    const session = await startSession({
      prompt,
      title: `M6: importer for ${partner.name}`,
      tags: ["greenproof", "m6-onboarding"],
    });
    await update(partner.id, {
      "Devin session": { url: session.url },
      Status: { select: { name: PARTNER_STATUS.working } },
    });
    return {
      partner: partner.name,
      pageId: partner.id,
      step: "started",
      sessionUrl: session.url,
      devinStatus: null,
      pullRequestUrl: null,
    };
  }

  const id = sessionIdFromUrl(partner.sessionUrl);
  if (!id) throw new Error(`${partner.name}'s Devin session link is not a session URL.`);
  const session = await getSession(id);
  if (session.pullRequestUrl && session.pullRequestUrl !== partner.pullRequestUrl) {
    await update(partner.id, {
      "Pull request": { url: session.pullRequestUrl },
      Status: { select: { name: PARTNER_STATUS.pr } },
    });
  }
  return {
    partner: partner.name,
    pageId: partner.id,
    step: "checked",
    sessionUrl: partner.sessionUrl,
    devinStatus: session.statusEnum ?? session.status,
    pullRequestUrl: session.pullRequestUrl ?? partner.pullRequestUrl,
  };
};

const starting = new Set<string>();

// Called for page events from the Notion webhook. Starts Devin only for a page in New partners that is
// New, has a sample file and no session yet; returns null for every other page.
export const startIfNew = async (pageId: string): Promise<OnboardingResult | null> => {
  const page = await notion()
    .pages.retrieve({ page_id: pageId })
    .catch(() => null);
  if (!page || !isFullPage(page) || page.in_trash) return null;
  if (page.parent.type !== "data_source_id" || !sameId(page.parent.data_source_id, process.env.NOTION_PARTNERS_DS)) {
    return null;
  }
  const partner = toPartner(page);
  if (partner.status !== PARTNER_STATUS.new || partner.sessionUrl || !partner.sample || starting.has(page.id)) {
    return null;
  }
  starting.add(page.id);
  try {
    return await advance(partner);
  } finally {
    starting.delete(page.id);
  }
};

// After Devin's callback, its API can lag a little before it reports the pull request, so check a few times.
export const recordPullRequest = async (pageId: string, tries = 6, delayMs = 20_000) => {
  for (let i = 0; i < tries; i++) {
    const [result] = await onboard(pageId);
    if (result?.pullRequestUrl) return result;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return null;
};

// With a page ID, onboards that partner. Without one, every partner that is New or Devin working.
export const onboard = async (pageId?: string): Promise<OnboardingResult[]> => {
  if (pageId) {
    const page = await notion().pages.retrieve({ page_id: pageId });
    if (!isFullPage(page) || page.in_trash) throw new Error(`No partner page ${pageId}.`);
    return [await advance(toPartner(page))];
  }
  const pages = await collectPaginatedAPI(notion().dataSources.query, {
    data_source_id: partnersSource(),
    filter_properties: FIELDS,
    filter: {
      or: [PARTNER_STATUS.new, PARTNER_STATUS.working].map((name) => ({ property: "Status", select: { equals: name } })),
    },
  });
  const results: OnboardingResult[] = [];
  for (const page of pages.filter(isFullPage)) results.push(await advance(toPartner(page)));
  return results;
};
