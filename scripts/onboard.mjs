// pnpm onboard [partner page ID] — asks the running app to onboard new partners through Devin.
// Run it once to start the Devin session, and again later to record the pull request in Notion.
const [pageId, base = "http://localhost:3000"] = process.argv.slice(2);

const res = await fetch(`${base.replace(/\/$/, "")}/api/onboarding`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "1" },
  body: JSON.stringify(pageId ? { pageId } : {}),
}).catch((error) => {
  console.error(`Could not reach ${base}: ${error.message}. Is the app running?`);
  process.exit(1);
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`${res.status}: ${body.error ?? "onboarding failed"}`);
  process.exit(1);
}
if (body.partners.length === 0) console.log("No partner is New or Devin working.");
for (const p of body.partners) {
  console.log(`${p.partner}: ${p.step === "started" ? "Devin session started" : `Devin is ${p.devinStatus}`}`);
  console.log(`  session: ${p.sessionUrl}`);
  if (p.pullRequestUrl) console.log(`  pull request: ${p.pullRequestUrl}`);
}
