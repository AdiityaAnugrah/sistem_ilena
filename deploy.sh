#!/bin/bash
# Deploy script — zero-downtime
# Usage: bash deploy.sh
set -euo pipefail

export PATH="/root/.nvm/versions/node/v22.14.0/bin:$PATH"

BASE=/mine/sistem_ilena/html
cd "$BASE"

echo "[1/7] Verify latest source..."
git pull --ff-only

echo "[2/7] Backend dependencies..."
cd "$BASE/backend"
npm ci --omit=dev

echo "[3/7] Verify and apply database migrations..."
node scripts/migrate-interior-costs.js --apply --deployment
node scripts/migrate-online-settlements.js --apply --deployment
node scripts/migrate-finance-source.js --apply --deployment
node scripts/migrate-lunarea.js --apply --deployment
node scripts/migrate-cancelled-sales.js --apply --deployment

echo "[4/7] Install and build frontend before switching services..."
cd "$BASE/frontend"
npm ci
npm run build

echo "[5/7] Reload backend (graceful)..."
pm2 reload ilena-backend --update-env

echo "[6/7] Reload frontend (graceful)..."
pm2 reload ilena-frontend --update-env

echo "[7/7] Production smoke checks..."
curl --fail --silent --show-error --retry 10 --retry-connrefused --retry-delay 2 http://127.0.0.1:5000/api/health | grep -q '"status":"OK"'
curl --fail --silent --show-error --retry 10 --retry-connrefused --retry-delay 2 http://127.0.0.1:3001/login >/dev/null

echo "Deploy selesai. Tidak ada downtime."
