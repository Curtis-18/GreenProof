<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## GreenProof project notes

- Package manager is pnpm. Verify with `pnpm lint`, `pnpm test` and `pnpm build` before opening a pull request.
- The task split, routes, environment variables and file ownership are in `docs/build-plan.pdf` (source: `docs/build-plan.html`). Stay inside the files your ticket owns.
- Read and write actions only through `lib/store/index.ts`. `STORE=mock` needs no keys; `STORE=notion` uses the Notion workspace.
- Files under `lib/store/` and `lib/types.ts` are also run directly by `node --test`, so inside them use relative imports with the `.ts` extension and `import type` for types. Elsewhere use the `@/` alias.
- Tests use the built-in Node test runner; name them `*.test.ts`.
- Secrets live in `.env.local` only. Never commit them or paste them into pull requests.
- Branches are named after the ticket (`m1-submit-api`, `c3-notion-store`); pull request titles start with the ticket number.
- Notion API version is `2026-12-01`. Queries return only the title unless `filter_properties` names the properties wanted (see `FIELDS` in `lib/store/notion.ts`). Rows are queried and created with data source IDs (`NOTION_*_DS`), not database IDs.
- `STORE=notion pnpm test` writes real rows to the Actions database with the AI reason "Store test action". Move them to the trash afterwards.
- `/api/stats` is cached for 5 seconds in `lib/stats-cache.ts`. Call `clearStatsCache()` from there after anything that changes totals (new action, webhook event). Route files cannot export extra functions, so the cache lives in `lib/`.
- `POST /api/actions` takes multipart form fields named `photo`, `groupCode`, `actionType`, `quantity`, `latitude`, `longitude`, `capturedAt` and optional `venueToken`. `scripts/seed.mjs` and the phone app both send these names.
- `pnpm qr` writes the demo QR codes to `public/qr/`; `pnpm seed` submits `seed/photos/` through the submit API. Both read `.env.local`.
