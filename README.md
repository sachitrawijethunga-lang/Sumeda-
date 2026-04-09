# EMR Production Workspace

This repository contains deployment and application assets for the Contabo-hosted EMR stack.

## Key Paths

- `app/`: primary application source (frontend + backend)
- `docker-compose.yml`: root deployment stack
- `nginx/`: reverse proxy configuration
- `deploy_emr.sh`: deployment bootstrap script

## Recommended Workflow

1. Configure `.env` with required secrets.
2. Validate app locally from `app/` with:
   - `npm run lint`
   - `npm run build`
3. For the existing live path, deploy using compose from the repository root.
4. For a safer immutable-image rollout, use:
   - `docker compose -f docker-compose.prod.yml build app`
   - `docker compose -f docker-compose.prod.yml up -d`
5. Follow the backup and rollback checklist in `app/docs/SAFE_ROLLOUT.md` before changing production deploy flow or Prisma schema behavior.
