// One-off setup of the GreenProof Notion workspace (ticket C2).
// Usage: node --env-file=.env.local scripts/notion-setup.mjs <root-page-id> [reports-page-id]
// Safe to re-run: finished steps are remembered in .notion-setup-state.json.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const [rootPage, reportsPageArg] = process.argv.slice(2);
if (!process.env.NOTION_TOKEN || !rootPage) {
  console.error("Need NOTION_TOKEN in .env.local and the root page id as the first argument.");
  process.exit(1);
}

const STATE_FILE = ".notion-setup-state.json";
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
const step = async (key, fn) => {
  if (state[key] === undefined) {
    state[key] = (await fn()) ?? true;
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
    console.log("done   ", key);
  } else console.log("skipped", key);
  return state[key];
};

const api = async (method, path, body) => {
  const res = await fetch(`https://api.notion.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.NOTION_TOKEN}`,
      "Notion-Version": "2026-12-01",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${json.code}: ${json.message}`);
  return json;
};

const text = (content) => [{ type: "text", text: { content } }];
const select = (...names) => ({ select: { options: names.map((name) => ({ name })) } });
const number = { number: { format: "number" } };

const createDb = (key, title, properties) =>
  step(`db:${key}`, async () => {
    const db = await api("POST", "/databases", {
      parent: { type: "page_id", page_id: rootPage },
      title: text(title),
      initial_data_source: { properties },
    });
    return { db: db.id, ds: db.data_sources[0].id };
  });

const addProps = (key, ds, properties) =>
  step(`props:${key}`, () => api("PATCH", `/data_sources/${ds}`, { properties }).then(() => true));

const addRow = (key, ds, properties) =>
  step(`row:${key}`, () =>
    api("POST", "/pages", { parent: { type: "data_source_id", data_source_id: ds }, properties }).then((p) => p.id),
  );

// Renames the automatically created reverse side of a two-way relation.
const renameReverse = (key, ds, targetDs, name) =>
  step(`rename:${key}`, async () => {
    const { properties } = await api("GET", `/data_sources/${targetDs}`);
    const reverse = Object.values(properties).find(
      (p) => p.type === "relation" && p.relation.data_source_id === ds && p.name !== name,
    );
    if (reverse) await api("PATCH", `/data_sources/${targetDs}`, { properties: { [reverse.id]: { name } } });
  });

const factors = await createDb("factors", "Emission Factors", {
  Name: { title: {} },
  Value: number,
  Unit: select("km"),
  Source: { url: {} },
  "Source year": number,
  Assumption: { rich_text: {} },
});

const reviewers = await createDb("reviewers", "Reviewers", {
  Name: { title: {} },
  Organisation: { rich_text: {} },
});

const groups = await createDb("groups", "Groups", {
  Name: { title: {} },
  "Group code": { rich_text: {} },
  Type: select("NGO", "School", "Church", "Community", "Event"),
  District: { rich_text: {} },
  "Funder report": { url: {} },
});

const actions = await createDb("actions", "Actions", {
  "Action ID": { title: {} },
  "Action type": select("Tree planted", "Cycled to TechX", "Plastic collected"),
  Quantity: number,
  Photo: { files: {} },
  Latitude: number,
  Longitude: number,
  "Captured at": { date: {} },
  "AI match score": number,
  "AI reason": { rich_text: {} },
  "Duplicate flag": { checkbox: {} },
  "Location score": number,
  Confidence: number,
  Status: select("Auto-verified", "Needs review", "Approved", "Rejected"),
  "Review note": { rich_text: {} },
  "Venue check-in": { checkbox: {} },
});

const tickets = await createDb("tickets", "Build Tickets", {
  Task: { title: {} },
  Owner: select("Devin", "Curtis", "Micheal"),
  Status: select("To do", "In progress", "PR open", "Merged"),
  "Devin session": { url: {} },
  "Pull request": { url: {} },
});

await addProps("actions-relations", actions.ds, {
  Group: { relation: { data_source_id: groups.ds, type: "dual_property", dual_property: {} } },
  Reviewer: { relation: { data_source_id: reviewers.ds, type: "dual_property", dual_property: {} } },
  "Emission factor": { relation: { data_source_id: factors.ds, type: "single_property", single_property: {} } },
});
await renameReverse("groups-actions", actions.ds, groups.ds, "Actions");
await renameReverse("reviewers-actions", actions.ds, reviewers.ds, "Actions reviewed");

// Rollups cannot filter by Status, so these helpers do the filtering. Each uses the one before.
await addProps("actions-factor-value", actions.ds, {
  "Factor value": {
    rollup: { relation_property_name: "Emission factor", rollup_property_name: "Value", function: "sum" },
  },
});
await addProps("actions-emissions", actions.ds, {
  "Emissions avoided (kg CO2e)": { formula: { expression: 'prop("Quantity") * prop("Factor value")' } },
});
await addProps("actions-counted", actions.ds, {
  Counted: {
    formula: { expression: 'if(prop("Status") == "Approved" or prop("Status") == "Auto-verified", 1, 0)' },
  },
});
await addProps("actions-verified", actions.ds, {
  "Verified trees": {
    formula: {
      expression: 'if(prop("Counted") == 1 and prop("Action type") == "Tree planted", prop("Quantity"), 0)',
    },
  },
  "Verified plastic": {
    formula: {
      expression: 'if(prop("Counted") == 1 and prop("Action type") == "Plastic collected", prop("Quantity"), 0)',
    },
  },
  "Verified kg": { formula: { expression: 'prop("Counted") * prop("Emissions avoided (kg CO2e)")' } },
});

const rollup = (target, fn = "sum") => ({
  rollup: { relation_property_name: "Actions", rollup_property_name: target, function: fn },
});
await addProps("groups-rollups", groups.ds, {
  "Verified actions": rollup("Counted"),
  "Trees verified": rollup("Verified trees"),
  "Plastic collected": rollup("Verified plastic"),
  "kg CO2e avoided": rollup("Verified kg"),
});
await addProps("reviewers-rollup", reviewers.ds, {
  "Reviews done": {
    rollup: { relation_property_name: "Actions reviewed", rollup_property_name: "Action ID", function: "count" },
  },
});

await step("view:needs-review", () =>
  api("POST", "/views", {
    database_id: actions.db,
    data_source_id: actions.ds,
    name: "Needs review",
    type: "table",
    filter: { property: "Status", select: { equals: "Needs review" } },
    sorts: [{ property: "Captured at", direction: "descending" }],
  }).then((v) => v.id),
);

const reportsPage = await step("page:reports", async () => {
  if (reportsPageArg) {
    await api("PATCH", `/pages/${reportsPageArg}`, { properties: { title: { title: text("Funder reports") } } });
    return reportsPageArg;
  }
  const page = await api("POST", "/pages", {
    parent: { type: "page_id", page_id: rootPage },
    properties: { title: { title: text("Funder reports") } },
  });
  return page.id;
});

for (const name of ["Curtis", "Micheal"])
  await addRow(`reviewer:${name}`, reviewers.ds, {
    Name: { title: text(name) },
    Organisation: { rich_text: text("GreenProof") },
  });

await addRow("group:TECHX", groups.ds, {
  Name: { title: text("TechX Riders") },
  "Group code": { rich_text: text("TECHX") },
  Type: { select: { name: "Event" } },
  District: { rich_text: text("Kampala") },
});

const ticketRows = [
  ["C1 Repo and scaffold", "Curtis", "Merged"],
  ["C2 Notion workspace", "Curtis", "In progress"],
  ["C3 Notion data layer", "Curtis", "To do"],
  ["C4 Public dashboard", "Curtis", "To do"],
  ["C5 Emission factor and seed data", "Curtis", "To do"],
  ["C6 QR codes", "Curtis", "To do"],
  ["M1 Submit API and scoring", "Micheal", "To do"],
  ["M2 Phone web app", "Micheal", "To do"],
  ["M3 Deployment", "Micheal", "To do"],
  ["M4 Notion webhook", "Micheal", "To do"],
  ["M5 Funder report", "Micheal", "To do"],
  ["M6 Devin partner onboarding", "Micheal", "To do"],
  ["M7 Rehearsal and backups", "Micheal", "To do"],
];
for (const [task, owner, status] of ticketRows)
  await addRow(`ticket:${task.slice(0, 2)}`, tickets.ds, {
    Task: { title: text(task) },
    Owner: { select: { name: owner } },
    Status: { select: { name: status } },
  });

const env = {
  NOTION_GROUPS_DB: groups.db,
  NOTION_ACTIONS_DB: actions.db,
  NOTION_REVIEWERS_DB: reviewers.db,
  NOTION_FACTORS_DB: factors.db,
  NOTION_TICKETS_DB: tickets.db,
  NOTION_GROUPS_DS: groups.ds,
  NOTION_ACTIONS_DS: actions.ds,
  NOTION_REVIEWERS_DS: reviewers.ds,
  NOTION_FACTORS_DS: factors.ds,
  NOTION_TICKETS_DS: tickets.ds,
  NOTION_REPORTS_PAGE: reportsPage,
};
let file = readFileSync(".env.local", "utf8");
for (const [key, value] of Object.entries(env)) {
  const line = `${key}=${value}`;
  file = new RegExp(`^${key}=.*$`, "m").test(file)
    ? file.replace(new RegExp(`^${key}=.*$`, "m"), line)
    : `${file.trimEnd()}\n${line}\n`;
}
writeFileSync(".env.local", file);
console.log("\nIDs written to .env.local");
