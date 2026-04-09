Administrative scripts in this folder are intentionally separated from routine workflow tooling.

These scripts can delete or rewrite live data:
- `reset-clean-slate.ts`
- `purge-patients.ts`
- `reset-auth-users.ts`
- `check-patient-purge.ts`

Use them only with:
- a verified backup
- explicit operator approval
- a non-production environment first whenever possible

The existing package scripts still work, but now point into this folder so the risk is easier to see during code review and maintenance.
