# GreenProof

GreenProof turns a community group's green actions into verified, auditable records that funders can trust. Built for the TechX Uganda 2026 Hackathon with Devin and Notion.

An action is captured on a phone, scored by three checks (AI photo match, duplicate photo, location), auto-verified or sent to a Notion review queue, and counted on a public dashboard.

## Run it

```bash
pnpm install
cp .env.example .env.local
pnpm dev
```

Open http://localhost:3000 for the dashboard and http://localhost:3000/submit for the phone app. With `STORE=mock` no keys are needed.

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` | Production build; must pass before merging |
| `pnpm lint` | ESLint |
| `pnpm test` | Store tests against the store selected by `STORE` |

## Where things are

- `docs/build-plan.pdf`: task split, contract between the two lanes, timeline.
- `lib/types.ts`: shared types.
- `lib/store/`: the store interface, the in-memory mock and the Notion implementation.
- `app/`: pages and API routes.
