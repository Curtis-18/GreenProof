# Demo day runbook — Friday 11 December

For Micheal, presenting alone. The checklist and fallbacks in `docs/build-plan.pdf` ("Before leaving for the venue") still apply; this page adds the commands.

## Start the app (15 minutes before)

Open two terminals in the GreenProof folder.

| Terminal | Commands | Ready when |
| --- | --- | --- |
| 1 | `git pull`, `pnpm install`, `pnpm build`, `pnpm start` | `✓ Ready` |
| 2 | `ngrok http 3000` | `https://broiler-coveting-gesture.ngrok-free.dev` is shown |

Then:

1. Warm up the photo code so the first judge is not slow: `curl.exe -X POST http://localhost:3000/api/actions`. An error about a multipart form is the expected answer.
2. On your phone, with Wi-Fi off, open the live address and tap **Visit Site** once (ngrok's free plan shows that page the first time).
3. Approve one action in Notion and watch the dashboard counter move.

If ngrok says `ERR_NGROK_334`, another ngrok is running: close it. If port 3000 is busy, an old `next start` is still running: close that terminal or end the node process.

## Addresses

| What | Where |
| --- | --- |
| Judges (QR on slide 2) | `https://broiler-coveting-gesture.ngrok-free.dev/submit` (`public/qr/app.png`) |
| Venue check-in for cyclists | `…/submit?venue=<VENUE_QR_TOKEN>` (`public/qr/venue.png`) |
| Dashboard on the projector | `http://localhost:3000`, so the projector never shows the ngrok page |
| Notion | Actions → **Needs review**; Funder reports; New partners; Build Tickets |

## Tonight

- `pnpm qr` writes `public/qr/app.png` and `public/qr/venue.png`. Put `app.png` large on slide 2 and print `venue.png` for the bike area.
- Submit real photos with your phone: trees, plastic, and bikes near CoCIS using the venue QR. Leave three or four in **Needs review** for the stage.
- `pnpm report TECHX` rebuilds the TechX Riders funder report. Open it on a big screen and check that it reads well.
- Record one clean run and keep the file on the laptop.

## What judges can submit

- **Tree planted**, counted in trees; the location must be in Uganda.
- **Cycled to TechX**, in km. It needs the venue QR check-in and must be within 2 km of the venue, otherwise it goes to review.
- **Plastic collected**, counted in bottles or bags; the location must be in Uganda.

A score of 80 or more is auto-verified. Anything lower goes to **Needs review**, where approving it in Notion moves the counter within seconds through the webhook. Photos are stored in Notion, so a reviewer sees them inline.

## The Devin and Notion story

1. **New partners → Lubigi Tree Keepers:** the page links the Devin session and pull request #10, an importer that takes 17 rows and rejects 3 with reasons.
2. **Automatic onboarding → Kawempe Schools Green Network:** adding a row with a sample file and Status **New** started a Devin session by itself, through the Notion webhook, and the session link appeared on the page within a minute. Its importer (semicolons, 12 rows taken, 3 rejected) is pull request #14, linked on the page automatically. Devin pushes its own pull requests only once Devin's GitHub integration includes Curtis-18/GreenProof; until then, a live demo goes as far as "Devin working".
3. **Build Tickets** shows every task with its pull request.

## Commands

| Command | Does |
| --- | --- |
| `pnpm report TECHX` | Rebuilds a group's funder report in Notion (`KYG`, `MGC` for the others). |
| `pnpm onboard` | Checks the Devin sessions of new partners and records their pull requests. |
| `pnpm qr` | Writes the two QR codes from `PUBLIC_BASE_URL` and `VENUE_QR_TOKEN`. |
| `STORE=mock pnpm test` | Runs the tests. Never run plain `pnpm test`: `.env.local` says `STORE=notion`, so it would write rows to Notion. |

## If something fails

| Problem | What to do |
| --- | --- |
| ngrok shows `ERR_NGROK_3200` (offline) | Terminal 2 stopped: run `ngrok http 3000` again. |
| A photo check says "could not run" | The AI model was busy. The action still goes to review: approve it in Notion. |
| Everything else | Use the table in the build plan: hotspot, wait and reload, approve by hand, or play the recording. |
