# Plan017 API: selective staging delivery

## Boundaries

Source: isolated /tmp/radio88-plan017-full-api. Canonical checkout, Docker, operational databases, mail, Calendar and real R2 were not modified or called. Tests use synthetic identities and disposable databases on localhost:55479 only. Browser/SSR/site/panel QA belongs to the parent task and is not counted as this API suite.

## Integration

Apply manifest files only after matching original SHA256. Apply additive migrations 0036, 0037 and 0038 in order. No automatic adoption, permission grants or gate activation occurs. SWEEPSTAKES_ENABLED defaults false. Existing campaign IDs, enrollment slugs, receipt numbers and audited promotion operations are reused. The public contract is in plan017-full-contract.md.

Adoption is explicit, fingerprint-bound and locked; blockedIds explain records requiring manual remediation. Missing dates or prize descriptions are not invented. Existing entries freeze material; processed media remains editable. Media-only save creates an unpublished current revision, does not pause operational state, and disables enrollment until republished. Public enrollmentEnabled matches that restriction. New object keys honor the existing sanitized R2_OBJECT_PREFIX; existing stored URLs are unchanged.

## Security and rollback

Capabilities are independent GLOBAL permissions without automatic grants. Mutations reauthorize after blocking locks; expected versions and actor/input-bound idempotency are enforced. Marker campaigns reject legacy registration, draw and generic campaign writes. Publication is distinct from entry opening. Unpublish/archive remove public access and block new enrollment; historical private receipts remain available. Archive blocks new audited draw/redraw, not historical prize delivery.

The transaction-local writer GUC distinguishes application modules from old application services, NOT arbitrary SQL clients with database credentials. Do not claim universal rollback safety. Before running an old application image, explicitly pause/unpublish adopted promotions and disable listener promotion/draw gates; review all old mutation paths. DB guards provide an additional tested defense, not a substitute for that rollback procedure.

No public winner listing is introduced. Session summary is minimal, owner results remain authenticated/private, and no new contact/document projections are added. Storage dependency injection is accepted only in test mode with a local host and *_test database; production storage defaults are unchanged.

## Limits

Public catalog uses a consistent repeatable-read projection and three bounded SQL queries, without gallery/full-text hydration. No production-scale performance benchmark is claimed. Admin full DTO listing may hydrate individual assets. History reads are bounded to latest 200 events; aliases are permanent. Archive is not physical deletion. Asset garbage collection is not automatic. No new draw/award motor or third-party legal authorization policy is invented.

Regression fixtures for Phase4/5/Stage6 explicitly seed pre-Plan017 campaigns using a transaction-local writer flag for the INSERT only. All service tests then run with the guard active; the helper commits/rolls back before releasing the connection.

## Executed validation

- Plan017 PostgreSQL: 17/17, including media-save publication coherence and R2 namespace.
- Plan016 PostgreSQL regressions with migrations 0036–0038: promotions 9/9; B3/B4 8/8; Phase4 13/13; Phase5 12/12; Stage6 12/12 (54 total).
- Unit suite: 314/314 across 40 files.
- TypeScript typecheck and build: passed.
- Provider calls: none; real image processing uses injected memory storage and snapshot S3 reads use a stub.
