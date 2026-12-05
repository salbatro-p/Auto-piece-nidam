# Documentation index

## Current entry points

- [Start here](START_HERE.md), [status](PROJECT_STATUS.md), [developer handoff](DEVELOPER_HANDOFF.md), [worklog](WORKLOG.md).
- [Live execution tracker #22](https://github.com/salbatro-p/Auto-piece-nidam/issues/22): latest checks, next actions and unresolved gates.
- [Contributor guide](../CONTRIBUTING.md), [current acceptance matrix](LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md).

## Architecture and requirements

- [Architecture/decisions/ERD](ARCHITECTURE.md), [PRD](PRD.md), [requirement traceability](TRACEABILITY.md), [implementation plan](IMPLEMENTATION_PLAN.md).
- [Threat model](THREAT_MODEL.md), [operations](OPERATIONS.md), [pinned Moroccan time policy](BUSINESS_TIMEZONE.md).
- [Phase 2 boundary](PHASE2_READINESS.md), `apps/shop/README.md`, shared contracts under `packages/contracts`.
- `blueprint/` preserves supplied specifications; `db/migrations/` is the physical schema authority. `evidence/openapi.json` is a dated generated API artifact, not a guarantee of later route coverage.

## Company operation

- [Windows setup/start/stop/update/recovery](WINDOWS_COMPANY_GUIDE_AR.md).
- [Android installation/offline/security](ANDROID_BUSINESS_AR.md), [actual phone compatibility scope](PHONE_COMPATIBILITY_AR.md).
- [Private shop network handoff](SHOP_NETWORK_HANDOFF.md), [stock workflow acceptance](STOCK_OPERATIONS_ACCEPTANCE.md).
- [Catalogue/media operator guide](GLOBAL_CATALOG_GUIDE.md), [Arabic image workflow](BUSINESS_MEDIA_GUIDE_AR.md).

## Catalogue, sources and visual evidence

- [Catalogue traceability](GLOBAL_CATALOG_TRACEABILITY.md), [delivery boundaries](GLOBAL_CATALOG_DELIVERY.md).
- [Source licence register](SOURCE_LICENSE_REGISTER.md), [part-model research](PART_MODEL_RESEARCH.md).
- [Four-perspective product review](FINAL_PRODUCT_REVIEW_2026-12-03.md), [counter UX review](COUNTER_UX_ACCEPTANCE_2026-11-26.md).
- [Open original UX issue #2](https://github.com/salbatro-p/Auto-piece-nidam/issues/2); physical/customer review gates remain open.

## Acceptance and history

- [5 December status](PROJECT_STATUS.md) preserves the failed baseline rehearsal and subsequent bounded-fix/current-company verification; the live tracker records later final-head/main results.
- [3 December matrix](LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md), [hardening measurements](CURRENT_HARDENING_2026-12-03.md).
- [APK23 evidence/hashes](evidence/android-23-2026-12-03/artifact-sha256.json), [large-load/WebKit evidence](evidence/hardening-2026-12-03/artifact-sha256.json).
- [Acceptance report index](ACCEPTANCE_REPORT.md), [22November matrix](LOCAL_PHASE1_2026-11-22.md), [workspace acceptance](WORKSPACE_ACCEPTANCE.md), [historical staging guide](STAGING_PILOT.md).

Older dated reports and screenshots stay at their original paths to preserve provenance. Interpret them at their recorded commit/environment. A successful historical run is not proof that current main is green; do not use old demo/staging instructions to reinstall an existing company.
