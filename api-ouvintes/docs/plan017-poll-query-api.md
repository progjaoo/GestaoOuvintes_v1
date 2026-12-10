# Plan017 - poll workspace query support

## Scope

API-only staging: /tmp/radio88-plan017-api. Source: /Users/joaomvalente/.codex/worktrees/feed-production-security/gestao/api-ouvintes. Read project Backend, Security and QA agents and adapted legacy .NET references to Fastify/PostgreSQL. Copied only source/API/database/tests and required package/TypeScript/Vitest config; node_modules is symlinked. No real env file, source checkout, panel, Docker, operational DB, provider or publication was modified. Five existing files change; no migration/grant/feature gate change.

## Fixed client contract

GET /api/admin/polls keeps programId UUID, state enum, after UUID and response {items,nextCursor}. It adds optional q:string max200 (trimmed), edition:YYYY-MM-DD validated as a real calendar date. Empty/whitespace q means no search. Search is case-insensitive literal substring across question, context, slug and program name ONLY. Percent/underscore/backslash are escaped before ILIKE binding, not interpreted as caller-controlled wildcard syntax. Quotes remain SQL parameters. No private message/name/neighborhood search is added.

edition filters the START date of the program edition, in civil America/Sao_Paulo, not the poll window, UTC day or overlapping editions. SQL uses >= local midnight and < next civil midnight. Existing program/state/UUID cursor filters combine with q/edition. Poll order remains id ASC, bounded100 items via SQL LIMIT101; nextCursor is the hundredth item's UUID only when more rows exist. Existing SQL session/scope/DENY/host-link predicates remain in force. total_messages stays unexposed; DTO and all capability requirements are unchanged.

GET /api/admin/participations keeps existing filters/response/DTO. Optional order=newest|oldest enables keyset traversal on (created_at,id), DESC/DESC or ASC/ASC respectively. after remains a UUID, not a new cursor format. A single SQL statement resolves this UUID inside the SAME radio, current permission/session/DENY/host scope AND programId/pollId/state filters as the returned rows. Unknown, inaccessible or no-longer-matching ordered cursor returns {items:[],nextCursor:null}; it never falls back to a foreign timestamp or to an unbounded first page. Stable ties use UUID ordering. Explicit changes of order/filters require the frontend to reset its cursor.

When order is OMITTED, legacy id ASC and p.id>after semantics are preserved, including compatibility for old callers. No private-text query key is accepted on participations (q/message return400); search of already loaded opinions belongs solely to frontend memory. No fetch-all endpoint, result/message count, moderation or write behavior is added. Both routes retain existing no-store headers and scoped read-only semantics; metadata read never substitutes for participation.read.

## Tests

Runner: sh /tmp/radio88-plan017-api/scripts/test-plan017-polls.sh
Unit/typecheck/build: same runner --unit.

Runner clears inherited env, disables dotenv file loading and pins ONLY postgresql://plan016:plan016-disposable-local@127.0.0.1:55479/plan017_polls_test. It applies existing migrations to that disposable DB, without application seeds. Unit and integration runs finish with tsc --noEmit and a TypeScript build into STAGING dist. Vitest --configLoader runner --no-cache avoids writes into shared dependencies. No email/storage/fetch/public snapshot provider is used; network fetch is forbidden by fixtures. Fixtures use unique IDs and remain in the disposable DB; the server is not stopped and no operational/browser DB is touched.

Final results: 309/309 unit tests in39files,9/9 real PostgreSQL tests,typecheck and build PASS. Six new unit cases validate strict date/q/order shapes, bound literals, retained authorization predicates and both SQL traversal modes. PostgreSQL covers civil midnight boundaries, metadata fields/literal escaping/no message search or new message counts, program/state/UUID filters,103 polls over two pages,207 timestamp-tied messages over three pages in each direction,legacy UUID order,unknown/cross-program/cross-state/unauthorized cursors,global/scoped/DENY/revoked links,independent poll/participation capabilities,radio isolation,strict invalid input and revoked sessions.

Limits: no panel/browser visual tests performed here; parent owns UI integration. No production-scale query-plan/load benchmark or new time-order index was added (migrations explicitly out of scope). Timestamp keyset pagination is not a multi-request frozen snapshot: insertion/moderation/link changes may invalidate an anchor or change the next visible page, while SQL authorization always applies. Test fixtures validate read queries, not complete public voting or moderation flows, which are unchanged.

## Integration artifacts

manifest.json includes api-ouvintes-prefixed relative paths plus original and staged SHA256. final.patch is a unified patch usable from the Gestao root after checking original hashes; do not copy staging env/dependencies/dist/logs into a checkout. results.json and logs record verification, not a deployment. Source files outside staging were never written by this agent.
