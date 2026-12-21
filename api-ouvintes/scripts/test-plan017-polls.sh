#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "${PLAN017_ISOLATED:-}" != 1 ]; then
 exec env -i PATH="$PATH" HOME="${HOME:-/tmp}" PLAN017_ISOLATED=1 /bin/sh "$0" "${1:-}"
fi
export DOTENV_CONFIG_PATH=/dev/null NODE_ENV=test
export DATABASE_URL=postgresql://plan016:plan016-disposable-local@127.0.0.1:55479/plan017_polls_test DATABASE_SSL=false
export JWT_SECRET=synthetic-jwt-secret-for-isolated-plan017-tests-0000000000 IP_HASH_SECRET=synthetic-ip-secret-only-for-plan017-test
export ADMIN_INITIAL_PASSWORD=synthetic-admin-password-only CAMPAIGN_STARTS_AT=2026-01-01T00:00:00Z
export POLLS_ENABLED=true PUBLIC_POLLS_ENABLED=false POLLS_PUBLIC_LOCAL_ENABLED=false
export GOOGLE_CALENDAR_ENABLED=false GOOGLE_CALENDAR_CRON_ENABLED=false
if [ "${1:-}" = '--unit' ]; then
 ./node_modules/.bin/vitest run --configLoader runner --no-cache tests/unit
else
 node --import tsx src/database/migrate.ts
 RUN_PLAN017_POLL_TESTS=true ./node_modules/.bin/vitest run --configLoader runner --no-cache tests/integration/plan017-poll-queries.test.ts
fi
./node_modules/.bin/tsc --noEmit -p tsconfig.json
./node_modules/.bin/tsc -p tsconfig.json
