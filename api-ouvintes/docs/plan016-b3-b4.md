# Plano016 B3/B4 - API staging only

## Scope and approved access

Implementation is isolated in /tmp/radio88-plan016-b34-api, copied without env, node_modules, dist or Git metadata. node_modules is a symlink to existing dependencies. No checkout, environment file, Docker, deployment or working database was changed. Backend, Security, QA and Tech Lead agent instructions were adapted from .NET/MySQL to the existing Fastify/PostgreSQL architecture.

The owner approved hosts seeing only name/neighborhood/poll messages for their programs. Promotion accounts and entries remain restricted to permissioned marketing/admin operators. No automatic grants, identity merging, new migrations or global poll query were added. Existing poll routes and their scope policies are unchanged.

## B3 contract

GET /api/admin/campaigns/:id/promotion-entries

Authentication and BOTH campaign.read and listener.read GLOBAL permissions are required. Existing requirePermission checks global scopes; own/participation/department grants do not suffice. Contacts require listener.phone.read GLOBAL; otherwise email and phone are explicitly null and their columns are not selected.

Strict query: page integer 1..1000000 (default 1), pageSize integer 1..50 (default 20), optional q string up to 100 characters (trimmed), optional status eligible|entered|withdrawn|disqualified. Search is only name, neighborhood and city. SQL parameters and escaped LIKE metacharacters prevent search injection/wildcard expansion.

Response: {data:[{receipt,registrationNumber:string,acceptedAt:ISO,ruleVersion:number,status,listener:{id,name,neighborhood,city,email:null|string,phone:null|string}}],pagination:{page,pageSize,total,totalPages}}.

Only promotion_entry joined to its exact participation/profile/account is listed. Legacy registrations or participations without promotion receipts are never included. No full CPF, ciphertext, lookup hash, password, IP or device data is selected. Profiles with deleted_at are explicitly omitted from rows AND totals; identities are never reconstructed. Ordering: accepted_at DESC, receipt DESC. Existing campaign with no entries (including legacy) returns 200 with an empty list; unknown campaign returns 404 after authorization. Responses, including errors, use private, no-store.

## B4

The directory and account history already required global listener.read through the shared pre-handler. This invariant is now explicitly documented at the hook and covered by PostgreSQL HTTP integration scenarios. Existing accountStatus verified|pending|legacy semantics, filters, contact masks and pagination remain unchanged. No poll endpoint was changed or introduced.

## Verification and handoff

Runner: sh /tmp/radio88-plan016-b34-api/scripts/test-plan016-b34.sh

The runner clears inherited environment, uses only synthetic settings and pins PostgreSQL to 127.0.0.1:55479/plan016_b34_test, user plan016. It applies existing migrations only to this disposable database, then runs tests/integration/plan016-b34.test.ts and typecheck. It uses node --import tsx (no CLI IPC socket), and Vitest configLoader runner / no-cache to avoid writes inside shared node_modules. Tests use synthetic @example.test emails and block fetch; no email jobs/provider calls or application seeds run. Fixtures use fresh UUIDs and may remain in the disposable database for inspection; reruns do not truncate data.

Eight integration cases cover global-versus-host scopes, both required permissions, contact permissions, exact DTO/no extra PII, deleted profiles, stable pagination, search/status filters, invalid queries, campaign/legacy isolation, empty/404, directory/detail access and preserved accountStatus filters. Department grants without membership are denied by existing authorization logic.

Local integration execution was blocked before migration by sandbox EPERM connecting to 127.0.0.1:55479. Main subsequently reported 8/8 integration tests passing with escalation. This agent did not independently rerun integration. The final page limit is 1000000; after that adjustment, the full unit suite (286/286) and typecheck passed locally. Main should revalidate integration against this final manifest if its earlier run preceded the page-limit adjustment.

Unit regression: 286/286 passing in 34 files, including four new query-contract tests. Typecheck passed. See test-results.json and test-unit.log for final verification. No browser, Docker, deploy or production verification was performed. This slice does not implement adjudication, awards, exports or automatic external-condition verification.

## Main validation and local application - 2026-11-23

Final integration runner rerun after page-limit adjustment: 8/8 passed in isolated plan016_b34_test. Source hashes checked before selective application. API and panel images rebuilt and applied only to local radio88-feed; API health OK, worker/institutional preserved. Panel full suite rerun in real checkout: 199/199, full lint and typecheck passed after removing unused binding/any in the previous promotion-rules test. UI authentication in BrowserOS requested; visual authenticated verification pending. No grants, migrations, production deployment, real entries, exports or identity merges.
