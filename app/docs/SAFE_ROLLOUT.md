# Safe Rollout Checklist

This checklist is for production changes that affect container startup, Prisma schema handling, or OpenMRS integration. It is designed to reduce downtime and prevent accidental data loss.

## 1. Capture a Known-Good Baseline

From `/root/emr-production/app`:

```bash
npm run lint
npm run test:baseline
```

Archive the generated baseline report:

```bash
cp test-results/baseline-report.json test-results/baseline-report.$(date +%Y%m%d-%H%M%S).json
```

## 2. Back Up PostgreSQL Before Schema or Deploy Work

Before the first Prisma migration or any production compose change, create a full dump:

```bash
docker compose exec -T db pg_dump -U openmrs -d openmrs > openmrs-$(date +%Y%m%d-%H%M%S).sql
```

Confirm the dump exists and is non-empty before proceeding.

## 3. Build the Production Image Before Restarting the App

Use the immutable production Dockerfile instead of relying on runtime `npm install`:

```bash
cd /root/emr-production/app
npm run deploy:validate
cd /root/emr-production
docker compose -f docker-compose.prod.yml build app
```

If this step fails, stop here. Do not restart the running stack.

## 4. Validate the Built Image in Isolation

Render the compose configuration first:

```bash
docker compose -f docker-compose.prod.yml config
```

If you have a safe staging or temporary host, bring up the stack there first. When that is not possible, at minimum verify the app image was built successfully before touching the live containers.

## 5. Roll Forward Deliberately

Prefer:

```bash
docker compose -f docker-compose.prod.yml up -d --build app nginx
```

Then verify:

- `/api/health` returns `200`
- login works
- patient search works
- encounter review loads
- prescription visibility and dispensing still work

## 6. Roll Back Quickly If Needed

If the new stack is unhealthy, return to the current compose path:

```bash
docker compose -f docker-compose.yml up -d --build app nginx
```

If a schema change was involved, restore from the PostgreSQL dump before attempting further deploys.

## 7. Prisma Safety Notes

- Do not switch production blindly from `prisma db push` to `prisma migrate`.
- Initialize migrations only after a verified backup exists.
- Test migration generation against a copy of production data first.
- Treat any Prisma plan that wants to drop or rename clinical columns as a manual review stop.
