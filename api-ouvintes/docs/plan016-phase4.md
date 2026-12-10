# Plano016 Phase4 - audited promotion draws (staging)

## Delivery and limits

Staging: /tmp/radio88-plan016-phase4-api. No real checkout, environment file, Docker, deployment, real promotion, working database or production data was modified by this agent. Existing dependencies are symlinked; env/node_modules/dist/git were excluded from the copy. Project Backend, Security, QA and Tech Lead instructions were adapted to Fastify/PostgreSQL. Migration 0034 was chosen after inspecting source/staging (latest 0033).

LISTENER_PROMOTION_DRAWS_ENABLED defaults to false. Enable only after responsible approval/homologation; no automatic grants were added. The flag controls new mutations, not legacy-bypass prevention. Existing protected promotions always reject legacy status/draw/redraw using PROMOTION_DRAW_WORKFLOW_REQUIRED, including with the new flag off. A DB trigger also rejects legacy draw insertion for protected campaigns. True legacy campaigns retain their existing workflow.

Results are provisional_pending_verification. Selection does not prove external tasks, legal compliance, manual verification, prize allocation or delivery. No public result publication, contacts, export, award handling or delivery endpoint was added.

## Fixed contract

GET/PUT /api/admin/campaigns/:id/promotion-rules: counts are versioned per regulation: winnerCount integer 1..100 (default 1), alternateCount integer 0..100 (default 0). alternateCount means TOTAL ordered alternates, not alternates per winner. GET root is {items,frozen,frozenReason}; items include counts, existing fields and enrollmentEnabled. frozenReason is entries_exist or null. First entry freezes rules/counts. Public promotion DTO also returns both counts; existing accepted regulation remains authoritative.

All new routes are under /api/admin/campaigns/:id. GET /promotion-draws requires GLOBAL campaign.read, listener.read and sweepstake.read. No contact permission is needed. Mutations additionally require GLOBAL sweepstake.draw (initial draw) or sweepstake.redraw (request/approval). Scoped own/participation/department grants never suffice.

- GET /promotion-draws: strict optional page 1..1000000 default 1, pageSize 1..50 default 20. Returns {enabled,currentDraw,pendingRedrawRequest,history,redrawRequests,historyPagination}. history contains draws newest sequence first; redrawRequests contains the request/approval trail for previousDrawId values on that history page. current/pending are independent of pagination. historyPagination={page,pageSize,total,totalPages}.
- POST /promotion-draws: strict body {ruleVersion:positiveInteger}.
- POST /promotion-redraw-requests: strict body {previousDrawId:UUID,reason:trimmedString10..1000}.
- POST /promotion-redraw-requests/:requestId/approve: strict body {}.

All mutations require Idempotency-Key UUID, accept no query parameters, and have rate limit 5/minute per route/IP. New responses are 201, replays 200: {replayed,draw}, except request returns {replayed,request}. Replays bind campaign, action, actor and original input; current authorization is required, including requester authorization during approval replay. Unknown UUID campaign/request returns 404; policy/gate/status/conflict/insufficient pool return 409. Responses use private, no-store. Generic rate-limit errors now preserve HTTP429 with a fixed safe envelope; Retry-After is preserved.

Draw={drawId,campaignId,sequence,ruleVersion,winnerCount,alternateCount,candidateCount,candidateHash,algorithm,createdAt,executedBy,previousDrawId,status,selections}. algorithm=node_crypto_partial_fisher_yates_v1. status=provisional_pending_verification. selections=[{receipt,registrationNumber:string,kind:winner|alternate,position}]. Position is 1-based independently within each kind. No names, neighborhood, city, contacts, CPF, password, device/IP or full candidate snapshot appears in the draw DTO.

Request={requestId,campaignId,previousDrawId,reason,requestedBy,requestedAt,approvedBy,approvedAt,drawId}; approval fields are null until approved. Session IDs/authorization versions remain private in persistence. Reasons are operator-supplied internal text and should never contain personal data. Audit metadata does not duplicate the free-text reason.

## Transaction/security model

Mutations lock campaign first, then the request when approving. Every service rechecks policy/type/closed/not-archived after the campaign lock and reloads authorization using the transaction client, not a stale pre-handler context. Session expiry uses clock_timestamp, not transaction-start now(). Authorization is rechecked once more after writes/possible FK waits, before commit; failures roll back result, approval and audit together. Approval checks a DIFFERENT actor and revalidates both approver and the requester's recorded session/version/current global permissions. No action is allowed on an inactive, expired or revoked identity.

Candidates come only from promotion_entry and exact participation/profile/account joins, with active verified accounts, active/nondeleted profiles and eligible/entered participations. A single READ COMMITTED statement defines eligibility at the snapshot instant. The campaign lock serializes draws against enrollment; no reverse-order account/profile locks are taken (enrollment locks account before campaign). Live profile changes after this instant do not rewrite the immutable historical snapshot.

Snapshots and selected receipts are stored atomically as immutable JSONB within each promotion_draw. No PII is captured, only receipt, registrationNumber, participationId, profileId and accepted ruleVersion. SHA256 hashes canonical receipt-sorted tuples [receipt,registrationNumber,participationId,profileId,ruleVersion], so JSONB key reordering cannot invalidate recomputation. Selection uses node:crypto.randomInt with partial Fisher-Yates, without replacement; insufficient candidates fail before persistence.

Redraw REPLACES THE ENTIRE selection (all winners AND all ordered alternates). It does not automatically promote an alternate. It uses only the original root snapshot, rechecks current account/profile/participation eligibility, and excludes EVERY winner/alternate selected in ANY previous draw. It requires the same count configuration and enough remaining candidates. UI confirmation must state this semantics explicitly. Approved requests and prior results remain immutable and visible in paginated history. A request/approval is not an automatic disqualification or prize delivery.

The schema is additive: versioned count columns, promotion_draw, promotion_redraw_request and promotion_redraw_approval. Update/delete triggers protect audit rows; cross-campaign links and same-actor approval have DB guards. No grants or identity merges were introduced. App-level write authority is still required; this is not protection against a database superuser.

## Verification

Runner: sh /tmp/radio88-plan016-phase4-api/scripts/test-plan016-phase4.sh
Unit/typecheck: sh /tmp/radio88-plan016-phase4-api/scripts/test-plan016-phase4.sh --unit

Runner clears inherited environment, uses only synthetic fixture configuration and pins 127.0.0.1:55479/plan016_phase4_test as plan016. The dedicated DB was created on the disposable server started by parent, and only existing migrations plus 0034 were applied there. No application seed or email provider runs; emails are @example.test and fetch is forbidden by fixture. Unique UUID fixtures remain for inspection; no truncation/drop is performed. Server/database are left running for parent's independent validation. Vitest configLoader runner/no-cache avoids shared dependency writes; node --import tsx avoids CLI IPC.

13/13 real PostgreSQL integration tests passed, covering exact counts/provisional DTO/no PII, insufficient pool, stale version, concurrent idempotency, immutable audit/history, late-entry exclusion, whole-selection replacement, reasons/different operator, concurrent approval, draw authorization revocation after lock, requester AND approver revocation after lock, campaign status change after lock, global scopes/strict validation/no contact requirement, rate limit, disabled gate/protected legacy bypass and true legacy behavior, withdrawn/deleted/disabled exclusion.

294/294 unit tests in 36 files and typecheck passed after the HTTP429 regression fix and canonical-hash adjustment. PostgreSQL 13/13 run preceded only the canonical-hash representation adjustment (same candidate/selection behavior); parent will independently rerun final manifest after integration. No browser, Docker or production verification was performed by this agent.

## Parent final verification

Selective15-file integration applied after original-hash checks. Final checkout runner now sets DOTENV_CONFIG_PATH=/dev/null and DATABASE_POOL_MAX=10; this avoids local dotenv pool settings contaminating concurrency tests. Final checkout13/13 PostgreSQL tests and294/294 unit tests plus typecheck passed after canonical-hash change. Panel225 tests/lint/types and all Docker images passed. Local0034 applied, API healthOK, panel/institutional200; runtime enrollment/draw flags remainfalse. BrowserOS checked rule-count fields with existing expired non-sweepstake fixture only; no real draw or promotion was created. No production deployment.
