# EMRFlex App

Production EMR frontend + backend service (Vite + React + Express + Prisma).

## Prerequisites

- Node.js `>=20 <21`
- npm
- PostgreSQL/OpenMRS endpoints configured via environment variables

## Environment

Copy and adjust:

```bash
cp .env.example .env
```

Required runtime variables include:

- `DATABASE_URL`
- `JWT_SECRET`
- `OPENMRS_API_USERNAME`
- `OPENMRS_API_PASSWORD`
- `CORS_ORIGIN`

## Local Development

```bash
npm install
npm run dev
```

## Production Start

```bash
npm run build
npm run start
```

## Validation Commands

```bash
npm run lint
npm run test:unit
npm run build
npm run smoke
```

Note: `npm run smoke` requires the app to be running at `http://localhost:3000` (or configure `BASE_URL`).

## Baseline Regression Run

Create a dedicated test env file first:

```bash
cp tests/.env.test.example tests/.env.test
```

Then fill in the real database, OpenMRS, and seeded test-account credentials. The baseline runner will:

- start the app on the test port from `tests/.env.test`
- pre-clean old `Playwright Baseline Patient` records
- run the focused Playwright safety-net suite
- write JSON output to `test-results/baseline-report.json`
- post-clean test-created patient records

Run it with:

```bash
npm run test:baseline
```

Set `EMR_BASELINE_PROJECTS=chromium` in `tests/.env.test` if you want the first baseline capture to stay on a single browser.

## Deployment And Migration Safety

```bash
npm run deploy:validate
npm run db:backup:check -- /absolute/path/to/openmrs-backup.sql
```

See `docs/SAFE_ROLLOUT.md` and `docs/PRISMA_MIGRATION_GUARDRAILS.md` before changing the production rollout or Prisma workflow.
