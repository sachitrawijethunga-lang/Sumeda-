#!/usr/bin/env bash
set -euo pipefail

CONTAINER_NAME="${CONTAINER_NAME:-emrflex-app}"
APP_DIR="/usr/src/app"
LOG_FILE="$APP_DIR/import-run.log"

if [[ -z "${OCL_API_TOKEN:-}" ]]; then
  echo "OCL_API_TOKEN is required"
  exit 1
fi

echo "[watchdog] starting for container=$CONTAINER_NAME"

while true; do
  if docker exec "$CONTAINER_NAME" sh -lc "grep -q '\\[raw-ocl-download\\] Completed\\.' '$LOG_FILE' 2>/dev/null"; then
    echo "[watchdog] import completed"
    exit 0
  fi

  if docker exec "$CONTAINER_NAME" sh -lc "pgrep -f 'raw-ocl-download.ts' >/dev/null"; then
    echo "[watchdog] import running"
  else
    echo "[watchdog] import not running, starting"
    docker exec -d \
      -e OCL_API_TOKEN="$OCL_API_TOKEN" \
      -e DANGER_CONFIRM=true \
      -e OCL_VERSION_ID="${OCL_VERSION_ID:-latest}" \
      "$CONTAINER_NAME" \
      sh -lc "cd '$APP_DIR' && npx tsx scripts/raw-ocl-download.ts --confirm >> import-run.log 2>&1"
  fi

  sleep 30
done
