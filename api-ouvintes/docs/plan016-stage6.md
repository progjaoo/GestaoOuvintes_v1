# Plano016 Stage6 API - operational queries and private listener journey

## Scope and privacy

Fresh staging: /tmp/radio88-plan016-stage6-api, copied from current API with migrations through0035. No real checkout, environment file, Docker, deployment, working database, operational fixtures, browser harness or mail provider was changed. Backend, Security, QA and Tech Lead project-agent instructions were read and adapted to Fastify/PostgreSQL. Parent integrates selected files and handles institutional facade/frontend, Docker and browser validation. No new migration, grant, gate, identity merge or public winner publication was added.

User-approved visibility is final: anonymous catalog only; entries/results only to their authenticated owner. No public winner names, other receipts, internal reasons, candidate hashes, administrator IDs, CPF or contact information in listener DTOs.

## Administrative contract

GET /api/admin/promotion-operations
GET /api/admin/listeners/:id/promotion-awards

Both require GLOBAL campaign.read, listener.read and promotion.prize.read. Scoped own/participation/department grants are insufficient. Listener-specific history uses ONLY promotion_entry.listener_profile_id=:id with the persisted receipt relationship. It never matches by CPF/phone/name/email or counts polls as promotion entries. Missing/deleted profile returns404 after authorization; a legacy profile sharing all textual fields returns an empty list if it has no award.

Strict query: page integer1..1000000 default1, pageSize1..50 default20; optional campaignId/prizeId UUID, fromDate/toDate true YYYY-MM-DD civil dates, status pending_verification|impeded|ready_for_pickup|expired|delivered|replaced, queue verification|delivery. Omit queue for all rows; all/pickup are invalid query values. Unknown keys and reversed/invalid date ranges are400. All SQL values are parameters.

Dates filter ALLOCATION TIME, not entry/delivery/verification time. fromDate includes that local midnight; toDate includes the entire local day by using < next civil midnight in PostgreSQL AT TIME ZONE America/Sao_Paulo. No UTC-day shortcut or host timezone assumption. Status follows existing Phase5 precedence: replaced, delivered, expired, impeded, ready_for_pickup, pending_verification. Verification queue includes pending_verification and impeded; delivery queue includes ONLY ready_for_pickup. Both exclude terminal/expired records. Status/queue filters combine by AND.

Response {enabled,data:Operation[],pagination:{page,pageSize,total,totalPages}}. Operation is the existing Phase5 Award DTO plus campaign:{id,slug,title}. It retains exact prize, delivery, listener locality/name and replacement fields from Phase5; no new PII field is added. Stable order allocated_at DESC,id DESC. enabled reflects LISTENER_PROMOTION_AWARDS_ENABLED; historical authorized reads remain available when this mutation gate is off. No filter-options metadata is added: reuse existing campaigns and per-campaign catalog APIs.

Contacts require BOTH GLOBAL promotion.award.contact and listener.phone.read. Without both, contact=null and contact columns are not selected. The shared transaction-bound Phase5 reader and finalAuth are reused; if an initial read had contact access, BOTH permissions are rechecked after all reads before returning, including after a blocked read. Base authorization is also revalidated using READ COMMITTED/current source state. A revoked permission/session causes denial rather than returning stale assembled data. Cache-Control: private, no-store.

## Anonymous catalog

GET /api/public/promotions (no listener-client/session/proxy header required)

Strict query {page,pageSize}, same bounds/defaults. Response {enabled,items,pagination}. Item is EXACTLY {slug,title,ruleVersion,winnerCount,alternateCount,startsAt,endsAt,enrollmentEnabled}. startsAt is ISO, endsAt ISO|null; number fields are integers. No full regulation/externalRequirements text appears here; fetch the established promotion detail for those. This avoids 50*14KB catalog responses. No campaign/administrative/account IDs, PII, result or sample item is synthesized.

Only protected, opted-in, active, nonarchived campaigns inside their open enrollment window are returned, joined to their current rule version. Future, closed, paused, expired, draft, archived and legacy/nonprotected campaigns are excluded. Stable order starts_at DESC,slug ASC. enabled is LISTENER_PROMOTIONS_ENABLED AND LISTENER_ACCOUNTS_ENABLED; disabled ->200 empty items/zero totals. No configuration is changed. Cache-Control:no-store.

## Authenticated owner's entries/results

GET /api/public/listener-account/promotion-entries

FLAT endpoint; no /promotions/entries alias or reserved slug. It is registered before the existing /promotions/:slug route. Strict query only page/pageSize: no client profile/account/receipt/CPF filters are accepted. Account feature registration and all established listener middleware still apply. Web uses HttpOnly cookie through trusted facade, proxy secret and validated forwarded client IP. Native uses opaque Bearer, no cookie and rejects browser Origin/Sec-Fetch disguise. No new token or credential mechanism. GET does not mutate or require a new CSRF flow.

Owner is derived exclusively from token-hash/session/transport, active verified account and active/nondeleted profile. The service reads only that listener_profile_id. The same source identity/session/expiry is revalidated after all reads and before commit; reset/revocation/profile reassignment during a blocked query rejects the entire result. No new session/account/profile locks in reverse enrollment order. All responses/errors inherit private,no-store, no-cache and noindex from listener routes.

Response {data,pagination}. Entry={receipt,registrationNumber:string,acceptedAt:ISO,ruleVersion:number,status,campaign:{slug,title,status,startsAt,endsAt},result}. Entry status is the persisted participation status. Stable order accepted_at DESC,receipt DESC. Campaign status/window are historical context; private history remains readable after closure. No merge with listener_registration/polls or anonymous messages.

result=null when no selection for that receipt exists (use neutral UI text: no individual result available). Otherwise result={status,selectionKind:winner|alternate,position:number,prize,delivery}. Status is provisional|verification|ready|delivered|replaced|expired|impeded. Provisional is an unallocated selected receipt; superseded selections/cancelled allocations are replaced. Allocated pending conditions are verification; impeded/expired are explicit but NEVER include administrative reasons. Both approved and nonexpired ->ready. Actual delivery ->delivered even after the pickup window. An explicitly promoted alternate keeps its original selectionKind/position as source audit context, with its own allocated status/prize; no automatic promotion occurs.

prize=null or {title,pickupLocation,pickupAddress,pickupInstructions,pickupDeadline,allowThirdParty}. These are only the business pickup details of this owner's allocated prize, not another person's contact/address. delivery=null or {recipientKind,deliveredAt}; no operator ID, internal reference, entered document/name or recipient personal data. No individual result is marked verified or delivered merely because a draw exists. Legacy admin reasons/hash/contact/candidate sets are never projected into this DTO.

Institutional facade mapping agreed with parent: public local GET /api/listener-account/promotions -> /api/public/promotions; own local GET /api/listener-account/promotion-entries -> /api/public/listener-account/promotion-entries. No facade code was changed by this API agent.

## Tests and handoff

Runner: sh /tmp/radio88-plan016-stage6-api/scripts/test-plan016-stage6.sh
Unit/typecheck: same runner --unit.

Runner clears inherited environment, disables dotenv file loading, uses only synthetic settings/keys, pins 127.0.0.1:55479/plan016_stage6_test, user plan016, and applies existing migrations only. Never run against work/production DB. Existing fixture catalog rows are archived within this dedicated DB before reruns to isolate the anonymous catalog; history is not truncated/deleted. New fixtures are UUID-based and use @example.test; fetch is forbidden and no signup/email provider call occurs. Other phase DBs and parent browser fixtures are untouched; server remains running.

Final validation: 12/12 real PostgreSQL tests, 303/303 unit tests in38files, typecheck passed. Integration covers inclusive SaoPaulo day boundaries, filters/status/queues/stable pages, all global permissions/separate contact grants, exact-profile history despite identical names/phones, strict invalid inputs, compact anonymous catalog/gate/window exclusions, identical owner web/native projections, every allocated result status plus provisional/null, no other-owner receipts/admin fields, transport/impersonation rejection, contact revocation during blocked admin read and listener revocation during blocked own read. Parent independently repeats after selective integration. No browser/Docker/deploy verification by this agent.
