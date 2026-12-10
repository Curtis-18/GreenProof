// pnpm report TECHX — asks the running app to (re)build that group's funder report in Notion.
// Pass a base URL as the second argument to use another server: pnpm report TECHX https://example.org
const [code, base = "http://localhost:3000"] = process.argv.slice(2);
if (!code) {
  console.error("Usage: pnpm report <group code or Notion page ID> [base URL]");
  process.exit(1);
}

const res = await fetch(`${base.replace(/\/$/, "")}/api/reports/${encodeURIComponent(code)}`, {
  method: "POST",
  headers: { "ngrok-skip-browser-warning": "1" },
}).catch((error) => {
  console.error(`Could not reach ${base}: ${error.message}. Is the app running?`);
  process.exit(1);
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`${res.status}: ${body.error ?? "the report failed"}`);
  process.exit(1);
}
console.log(`${body.group}: ${body.verifiedActions} verified actions, ${body.photos} photos.`);
console.log(body.url);
