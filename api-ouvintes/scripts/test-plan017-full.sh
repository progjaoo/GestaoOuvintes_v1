#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
if [ "${PLAN017_FULL_ISOLATED:-}" != 1 ]; then
  exec env -i PATH="$PATH" HOME="${HOME:-/tmp}" PLAN017_FULL_ISOLATED=1 /bin/sh "$0" "${1:-}"
fi
export DOTENV_CONFIG_PATH=/dev/null DATABASE_POOL_MAX=10
export NODE_ENV=test DATABASE_URL=postgresql://plan016:plan016-disposable-local@127.0.0.1:55479/plan017_full_test DATABASE_SSL=false
export ADMIN_INITIAL_PASSWORD=synthetic-admin-password-only CAMPAIGN_STARTS_AT=2026-01-01T00:00:00Z
export ADMIN_APP_BASE_URL=http://127.0.0.1:8081
export JWT_SECRET=synthetic-jwt-secret-only-for-disposable-tests-00000000 IP_HASH_SECRET=synthetic-ip-secret-only-for-tests-000000000000000
export LISTENER_CPF_ENCRYPTION_KEY=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa LISTENER_CPF_HMAC_KEY=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export LISTENER_ACCOUNTS_ENABLED=true LISTENER_PROMOTIONS_ENABLED=true LISTENER_DIRECTORY_ENABLED=true LISTENER_APP_BASE_URL=http://127.0.0.1:8086
export LISTENER_PROMOTION_DRAWS_ENABLED=true
export LISTENER_PROMOTION_AWARDS_ENABLED=true
export LISTENER_WEB_PROXY_SECRET=synthetic-proxy-secret-only-for-tests-00000000000
export RESEND_API_KEY=re_fixture_no_network RESEND_FROM_EMAIL='Radio Test <test@example.test>'
export GOOGLE_CALENDAR_ENABLED=false GOOGLE_CALENDAR_CRON_ENABLED=false
export SWEEPSTAKES_ENABLED=true R2_PUBLIC_BASE_URL=http://127.0.0.1:3017/__qa-media
export PUBLIC_CONFIG_NAMESPACE=test/radio-88
if [ "${1:-}" = '--unit' ]; then
  export LISTENER_ACCOUNTS_ENABLED=false LISTENER_PROMOTIONS_ENABLED=false LISTENER_DIRECTORY_ENABLED=false
export LISTENER_PROMOTION_DRAWS_ENABLED=true
export LISTENER_PROMOTION_AWARDS_ENABLED=true
  ./node_modules/.bin/vitest run --configLoader runner --no-cache tests/unit
else
  node --import tsx src/database/migrate.ts
  RUN_PLAN017_FULL_TESTS=true ./node_modules/.bin/vitest run --configLoader runner --no-cache tests/integration/plan017-full.test.ts
fi
./node_modules/.bin/tsc --noEmit -p tsconfig.json

./node_modules/.bin/tsc -p tsconfig.json
