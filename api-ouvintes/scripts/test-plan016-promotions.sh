#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
export NODE_ENV=test DATABASE_URL=postgresql://plan016:plan016-disposable-local@127.0.0.1:55479/plan016_promotions_test DATABASE_SSL=false
export ADMIN_INITIAL_PASSWORD=synthetic-admin-password-only CAMPAIGN_STARTS_AT=2026-01-01T00:00:00Z
export ADMIN_APP_BASE_URL=http://127.0.0.1:8081

export LISTENER_CPF_ENCRYPTION_KEY=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa LISTENER_CPF_HMAC_KEY=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export RESEND_API_KEY=re_fixture_no_network RESEND_FROM_EMAIL="Radio Test <test@example.test>"

export JWT_SECRET=synthetic-jwt-secret-only-for-disposable-tests-00000000 IP_HASH_SECRET=synthetic-ip-secret-only-for-tests-000000000000000
export LISTENER_ACCOUNTS_ENABLED=true LISTENER_PROMOTIONS_ENABLED=true LISTENER_DIRECTORY_ENABLED=true LISTENER_APP_BASE_URL=http://127.0.0.1:8086
export LISTENER_WEB_PROXY_SECRET=synthetic-proxy-secret-only-for-tests-00000000000
unset VERCEL_ENV
if [ "${1:-}" = "--unit" ]; then
  export LISTENER_ACCOUNTS_ENABLED=false LISTENER_PROMOTIONS_ENABLED=false LISTENER_DIRECTORY_ENABLED=false

  ./node_modules/.bin/vitest run --configLoader runner tests/unit
  exit
fi
./node_modules/.bin/tsx src/database/migrate.ts
RUN_PROMOTION_TESTS=true ./node_modules/.bin/vitest run --configLoader runner tests/integration/promotion-entry.test.ts
./node_modules/.bin/tsc --noEmit -p tsconfig.json
