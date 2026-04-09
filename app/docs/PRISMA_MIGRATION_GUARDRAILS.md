# Prisma Migration Guardrails

This project should not switch production database workflows casually. Use these guardrails before introducing Prisma migrations on live clinical data.

## Required Sequence

1. Capture a verified PostgreSQL dump.
2. Run the app baseline checks.
3. Generate migration SQL against a non-production copy first.
4. Review any destructive SQL manually.
5. Apply to production only during a controlled window with rollback ready.

## Backup Gate

Verify a dump file exists before any migration-init work:

```bash
npm run db:backup:check -- /absolute/path/to/openmrs-backup.sql
```

## Suggested First Dry Run

Use a non-production database copy:

```bash
npx prisma migrate diff \
  --from-url "$DATABASE_URL" \
  --to-schema-datamodel prisma/schema.prisma \
  --script
```

Do not run that directly against production until you have already validated the SQL on a copy and taken a fresh dump.

## Stop Conditions

Pause and review manually if the generated SQL:

- drops tables or columns
- renames clinical columns unexpectedly
- changes identifier, encounter, prescription, or inventory tables without a matching rollback plan
- requires a shadow database you have not configured intentionally

## Notes

- `prisma db push` may still be the lower-risk short-term option for non-destructive local changes, but it is not a substitute for a governed production migration workflow.
- Keep migration rollout separate from container rollout when possible so failures are easier to isolate.
