# Plan017 full API fixed contract (implementation in staging)

Gate SWEEPSTAKES_ENABLED defaultfalse. No automatic grants. Independent GLOBAL capabilities: sweepstake.page.read, sweepstake.page.edit, sweepstake.page.publish, sweepstake.entries.manage, sweepstake.archive, sweepstake.media.upload, sweepstake.adopt. Existing Plan016 operational APIs/permissions remain unchanged (entries, draws, prizes, verification, contact and delivery keep campaign IDs). Legacy /api/admin/sweepstakes/:campaignId/status|draw|redraw remain separate handlers, and reject protected markers regardless gate.

## Editor input

Draft={internalName:string2..160,slug:string lowercase-hyphen max100,title:string2..160,summary:string0..500,description:string0..12000,prizeDescription:string0..4000,programId:UUID|null,startsAt:ISO|null,endsAt:ISO|null,privacyNoticeVersion:string1..30,privacyNoticeUrl:string1..2048,termsUrl:string|null,regulation:string0..12000,externalRequirements:string0..2000,winnerCount:int1..100,alternateCount:int0..100,cover:MediaRef|null,gallery:MediaRef[0..6]}.
MediaRef={assetId:UUID,altText:string2..220,focalX:number0..1 default0.5,focalY:number0..1 default0.5}. No remote image URL, HTML, script or embed input. Text is plain text. Catalog editor may store incomplete window/regulation in draft. Publication requires valid window, complete regulation, processed cover+alt. First entry freezes all material/editorial text, slug, counts, program/window/privacy; only cover/gallery/alt/focal may change afterwards (conservative no silent material edits). Editing material configuration while active is rejected with MATERIAL_EDIT_REQUIRES_PAUSE; an operator with entries.manage must explicitly pause first, then save/publish/reopen. Editor capability never implicitly pauses entries.

## Admin routes, prefix /api/admin/sweepstakes

GET / strict {page1..1e6 default1,pageSize1..50 default20,q?:string200,state?:draft|published|unpublished|archived} ->{enabled,items:Sweepstake[],pagination} requires page.read.
POST / Draft ->{replayed,item:Sweepstake} requires page.edit.
GET /:id ->{item:Sweepstake} requires page.read.
PUT /:id Draft+expectedVersion ->{replayed,item} requires page.edit.
POST /:id/publish|unpublish strict{expectedVersion} requires page.publish.
POST /:id/archive strict{expectedVersion} requires sweepstake.archive.
POST /:id/entries strict{expectedVersion,action:open|pause|close} requires entries.manage. Opening requires current revision published and complete rules, and gate permits enrollment; never automatic entry/draw. Unpublish leaves existing enrollment state unchanged; archive pauses new entries and removes page, preserving operational history.
GET /:id/history ->{items:[{version,action,actorId,createdAt}]} requires page.read; no listener info.
GET /adoption ->{eligibleIds:UUID[],fingerprint:string,legacyCount:number,alreadyAdopted:number} requires sweepstake.adopt. POST /adoption {campaignIds:UUID[1..100],expectedFingerprint} ->{replayed,adoptedIds}; dry-run first, transaction revalidates fingerprint/current promotion_policy; never adopts by type/name, never recreates entries/numbers/draws. New markers adopted unpublished, cover null, must explicitly publish.
POST /assets multipart single file (<=10MiB JPEG/PNG/WebP/AVIF) requires media.upload ->Asset. Real image processing/rotation/limits and WebP variants; no external URL fetch.
All admin mutations except asset upload require Idempotency-Key UUID; newPOST201/replay200, PUT/commands200. Header/body/query strict; expected version conflicts409. Responses private,no-store; auth/session revalidated after locks and writes. No physical DELETE endpoint: archive is controlled removal.

Sweepstake={id,version,currentRevision:number,campaignStatus:draft|active|paused|closed,state:draft|published|unpublished|archived,publicPath:string|null,entriesState:draft|upcoming|open|paused|closed,frozen:boolean,ruleVersion:number|null,draft:Draft,cover:AssetView|null,gallery:AssetView[],publishedRevision:number|null,createdAt,updatedAt}. Same id is campaignId for existing Plan016 operational dialogs. Asset={id,url,width,height,variants:[{url,width,height}]}; AssetView adds altText,focalX,focalY.

## Public

GET /api/public/sweepstakes strict {page,pageSize,state?:upcoming|open|paused|closed} ->{enabled,items:PublicSweepstake[],pagination}. All and only published nonarchived pages, including future/closed; gatefalseempty. Bounded max50. Summary items include same fields as detail summary has {slug,title,summary,publicPath,cover,startsAt,endsAt,entriesState,enrollmentEnabled,winnerCount,alternateCount,ruleVersion}. No result/candidate/listener/admin IDs.
GET /api/public/sweepstakes/:slug ->PublicSweepstake={slug,title,summary,description,prizeDescription,publicPath,cover,gallery,startsAt,endsAt,entriesState,enrollmentEnabled,winnerCount,alternateCount,ruleVersion,regulation,externalRequirements,privacyNoticeUrl,termsUrl,enrollmentSlug,redirectTo:string|null}. Resolve old published slug aliases; publicPath always canonical /sorteio-:slug and redirectTo canonical path when alias requested. New entry submission REUSES POST /api/public/listener-account/promotions/:enrollmentSlug/entries body{ruleVersion,accepted:true}, established web/native security, no profileID. enrollmentSlug is immutable operational campaign slug, separate from editorial aliases. Existing /promocoes compatibility retained. No winner publication.

GET /api/public/listener-account/session-summary through existing facade/transport ->{authenticated:true,subject:opaque profile UUID,displayName:firstName,csrfToken?:webOnly,expiresAt}. Missing/invalid session401, no full profile/CPF/phone/email. Private,no-store. Logout continues established endpoint/CSRF; frontend clears/revalidates all private state. Existing own receipts endpoint unchanged.

## Banner

Existing banner create/update actionType adds sweepstake_page with sweepstakeId UUID required, destinationUrl null, openInNewTab false, scrollToEntry boolean defaultfalse. ID has FK to marker, public destination resolved from current publication. Public banner DTO adds sweepstakeId,publicPath,scrollToEntry; destinationUrl is resolved canonical path (with #inscricao if selected) for this typed action. Unpublished/archived destination hides the public banner, never falls back to a legacy modal/other active campaign. Legacy actions retained. Same new fields present in admin DTO for editor. API validates target publication on save/activation.

## Storage test seam

buildApp({sweepstakeStorage?:MediaStorage}) accepts existing interface put/delete/publicUrl. Injection allowed ONLY NODE_ENV=test and DATABASE_URL database name ending _test (local host); otherwise throws. No production testdriver env or fake storage default. Default new upload uses existing createMediaStorage() (r2 or503). Tests use in-memory port and real image processor. Parent isolated runtime may use filesystem/HTTP adapter in custom boot script and pass the port; no realR2 credentials/provider needed.

Adoption initialization: description/prizeDescription copy existing campaign.description exactly. Missing/oversized/incompatible source text or a frozen window without an end is reported in blockedIds:[{id,reasons}] and excluded from eligibleIds; no end date or prize text is invented. No invented prize terms. This snapshot is audited at adoption and remains frozen for existing entries; cover/alt/focal/gallery may be supplied before publication.

Migrations0036/0037/0038 are additive and must all apply in order;0036 was frozen after parentQA applied it. Fingerprint includes current rule/window/material/counter/entry/draw/award state, not only IDs. Public catalog uses one repeatable-read snapshot and two bulk queries plus its clock read (no per-row gallery reads). History is latest200 events. No physical delete or automatic asset cleanup.

New module draft rules cannot be read through the old campaign.read-only promotion-rules route: marker targets additionally require sweepstake.page.read. Operational Plan016 entry/draw/prize capabilities remain their existing independent requirements. Archive blocks new draws/redraws; historical prize contact/verification/delivery remain governed by their existing capabilities and liabilities.

Media-only saves do not pause campaign status, but create an unpublished current revision: detail/catalog enrollmentEnabled=false until that revision is published. Enrollment requires matching current/published revision and current rule version. New uploaded keys use the existing sanitized R2_OBJECT_PREFIX followed by /sweepstakes/ and immutable UUID keys; stored historical URLs are unchanged.
