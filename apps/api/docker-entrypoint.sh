#!/bin/sh
set -e
# Apply database migrations, load base data, then (demo only) sample data, then start.
cd /repo/packages/db
./node_modules/.bin/prisma migrate deploy
./node_modules/.bin/tsx prisma/seed.ts
cd /repo
if [ "$SEED_DEMO" = "true" ]; then
  node apps/api/dist/scripts/seed-demo.js || echo "Demo seed skipped"
fi
exec node apps/api/dist/main.js
