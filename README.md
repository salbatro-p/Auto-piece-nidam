# AutoParts Morocco — private Business, shared commerce backend

[Developer start here](docs/START_HERE.md) · [Current status](docs/PROJECT_STATUS.md) · [Resume this task](docs/DEVELOPER_HANDOFF.md) · [Live execution tracker #22](https://github.com/salbatro-p/Auto-piece-nidam/issues/22)

Existing, working **AutoParts Business** for a Moroccan parts company: private tablet POS and owner phone, AR / FR / EN with RTL, one authoritative inventory backend. Continue this repository; preserve its code, data and history. **Full company adoption is not signed off.** Public AutoParts Shop is a separate Phase 2 application boundary and is not launched.

**5 December 2026 checkpoint:** baseline main `8337fa6` contains PR #21 and migration 018. Signed [Android build 23](https://github.com/salbatro-p/Auto-piece-nidam/releases/tag/business-android-23) is available. Its company-network rehearsal failed after a test session expired during tool installation; the bounded fix in [PR #23](https://github.com/salbatro-p/Auto-piece-nidam/pull/23) passed 78/78 Windows core/API cases and the exact-head company/staff/receipt/restore rehearsal. Full final-head checks and subsequent merged-main verification must still be accepted separately. [Status and exact evidence](docs/PROJECT_STATUS.md), [live tracker #22](https://github.com/salbatro-p/Auto-piece-nidam/issues/22) and the linked post-run report distinguish these checkpoints from real-company adoption.

For the existing company use the [Windows owner guide](docs/WINDOWS_COMPANY_GUIDE_AR.md) and [Android guide](docs/ANDROID_BUSINESS_AR.md). The company is stored on D; its configured desktop address is `https://127.0.0.1:4289/`. Its existing Start path, owner login, AR/FR/EN and isolated recovery of a fresh scheduled archive passed on 5 December. Runtime availability can change when the host stops; use the guide's Status check. Reuse the activated owner and preserve this company's explicitly chosen password-only policy. The demo addresses below are not the company.

## Repository map

| Path | Purpose |
|---|---|
| `apps/business` | Private React/Vite Business interface; native Android wrapper under `android/` |
| `apps/api/src` | Fastify authentication, authorization, catalogue, inventory, purchasing and imports |
| `apps/shop` | Separate future public Shop boundary; not a completed ecommerce application |
| `packages/contracts`, `packages/i18n` | Shared contracts, merchandise taxonomy, translations and formatting |
| `db/migrations` | Additive authoritative PostgreSQL schema; currently 001–018 |
| `scripts`, `infrastructure` | Company/demo operation, Android builds, backup/recovery and private-network rehearsal |
| `tests`, `apps/api/tests` | Browser, native, core/API and integrity verification |
| `docs`, `docs/evidence` | [Documentation index](docs/README.md), dated acceptance and source-linked evidence |
| `blueprint`, `samples` | Preserved requirements and import examples; not company inventory |

Read [CONTRIBUTING.md](CONTRIBUTING.md) before modifying data or tests. The [worklog](docs/WORKLOG.md) records completed work and failed attempts. [Current acceptance](docs/LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md) and [the live tracker](https://github.com/salbatro-p/Auto-piece-nidam/issues/22) govern release claims.

Catalog reference imports, internally reviewed illustrations, and the initial real model-year sample are documented in the [catalog operator guide](docs/GLOBAL_CATALOG_GUIDE.md) and [requirement matrix](docs/GLOBAL_CATALOG_TRACEABILITY.md).

Use the top-bar search or Ctrl+K / Cmd+K to find parts, vehicles, suppliers and bins. The owner overview provides task shortcuts, and guided registration is in the catalog. See the [workspace guide and acceptance record](docs/WORKSPACE_ACCEPTANCE.md) and the [isolated HTTPS staging guide](docs/STAGING_PILOT.md).

## Start an isolated developer demo on Windows

Use a fresh development checkout and a disposable local database, never the existing company configuration. Requires Node 24.16.x, PostgreSQL 18 binaries and PowerShell 7. The setup script reads `.local/postgres-path.txt` when the isolated demo data directory has been moved to another drive. Demo Business uses `http://127.0.0.1:4173/`; demo API uses `http://127.0.0.1:4310/api/health`.

```powershell
npm ci
npm run setup:local
npm run db:migrate
npm run db:seed
```

Run these in separate terminals:

```powershell
npm run dev:api
npm run build
npm run preview:business
```

Read `.local/DEMO-ACCESS.md` for the generated local demonstration credentials. Owner and manager require an authenticator code; `npm run demo:otp` displays the current **local demo** code. Never put credentials in commits, screenshots or chat. Accounts and stock are synthetic. Seeding an existing demo does not reset its transactions.

For editing with automatic reload use `npm run dev:business` instead of the preview. Browser acceptance uses the built preview, including its real service worker and content security policy. If the default temporary directory is inaccessible, choose an existing writable private temporary directory and set `TEMP` and `TMP` in that terminal before running Node tools.

## Implemented workflows

- Always-visible Arabic, French and English controls; RTL; per-user language preferences; language changes preserve current drafts, images, carts and sessions. System dialogs have their own accessible language controls.
- Invited staff, scoped roles, privileged MFA, session locking, access revocation, immutable audit records and server-side authorization.
- Trilingual catalog, exact SKU/OEM/barcode search, manufacturer identity, translation review records, rights-checked sources, exact vehicle variants and evidence-based fitment review.
- v1.3 exact-reference image galleries, separate vehicle/diagram media, private thumbnails, versioned rights and explicit internal/public review. Revoked, expired or changed license terms stop previously approved display until reviewed again. Legacy uploads remain unapproved and can be matched/migrated through the review screen.
- Make → model → generation → production year/market → engine/equipment filtering, with exact variant selection before verified results. Separate diagram view states clearly when no licensed diagram is available.
- Photo collection report prioritizes stocked SKUs by recent sales and highlights missing, disputed and low-resolution photos. Multi-angle upload shows progress and resumes unknown outcomes without duplicate assets. CSV/Excel manifests plus ZIP photos are previewed, processed per row and recoverable by selecting the same files/license after reopening.
- Receipts in pieces or cartons, reservations, sales, warehouse and bin transfers, quarantined returns, inspection, counts with a different approver and ledger reconciliation.
- Suppliers, purchase orders, protected cost fields, printable quotations and receipts, exact MAD tax arithmetic and explicit unconfigured-tax state.
- Shared, pinned Moroccan timezone data for receipts and daily sales, including the September 2026 change. Stored instants stay UTC; receipt creation dates come from the saved sale. See [business timezone policy](docs/BUSINESS_TIMEZONE.md).
- Supplier references with concurrent-edit protection; source-reviewed replacement chains with cycle prevention and withdrawal. Replacement references do not establish vehicle compatibility.
- CSV/XLSX opening-count previews, a different authorized approver, and atomic opening ledger entries. Previous movements prevent an opening import. Up to 500 rows per counted file; quantities are pieces.
- A streamed trilingual product-master CSV export and locale-selected stock exports. Spreadsheet formula prefixes are escaped; import identifier columns as text in spreadsheet software to preserve leading zeros.
- CSV/XLSX preview and approval, separate localized columns, template mapping, durable 100,000-row imports with restart checkpoints and safe compensation. Claimed imported translation reviews require explicit catalog approval.
- Private responsive PWA shell. Offline stock writes are not queued. Lost-response recovery uses the authoritative request result before retrying an idempotent mutation.

## Verification

```powershell
npm run lint
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run test:phones
npm audit
```

Install the required Playwright Chromium and WebKit engines before these browser tests. Use the generated demo configuration only. All commands and CI boundaries are explained in [the contributor guide](CONTRIBUTING.md); running tests against the company's inventory is prohibited.

The API suite creates and drops its own isolated test database. Browser tests use the synthetic local demo and leave auditable demo transactions. Load and restore drills retain separately named local databases for inspection:

```powershell
node --env-file=.env --import=tsx scripts/performance.mts
node --env-file=.env --import=tsx scripts/import-benchmark.mts
node --env-file=.env --import=tsx scripts/restore-drill.mts
node --env-file=.env --import=tsx scripts/database-restart-drill.mts
```

For the five-minute pool-pressure drill, set `BENCHMARK_DATABASE` to the isolated `autoparts_load_...` database produced by the performance script, then run `node --env-file=.env --import=tsx scripts/pool-soak.mts`. The drill rejects unmarked or nonlocal databases. It sends 30 bursts of 100 simultaneous requests, checks duplicate receipt outcomes, bounded connections/memory, and full warehouse/bin reconciliation. It changes only synthetic stock in that separate load database. This bounded drill is not a multi-hour staging soak.

Observed evidence is in [docs/evidence](docs/evidence). Consult [acceptance status](docs/ACCEPTANCE_REPORT.md), [requirement traceability](docs/TRACEABILITY.md) and the [Arabic image-workflow guide](docs/BUSINESS_MEDIA_GUIDE_AR.md). Browser emulation does not substitute for testing the company's actual tablets, phones, scanners or screen readers. Authored translations have not been professionally approved. Tax settings and real opening stock require company review.

Run `node scripts/verify-evidence.mjs` to check that the saved source and evidence files still match their recorded hashes. This verifies artifact integrity; it does not rerun tests or turn an untested release gate into a pass.

## Application boundaries

`apps/business` is the private staff interface. `apps/api` is the authoritative backend. PostgreSQL stores the ledger, reservations, catalog and financial snapshots. `packages/i18n` is shared localization; `packages/contracts` defines public projection and future payment/shipping boundaries. `apps/shop` is reserved for the separate Phase 2 public application. It must never receive Business bundles or unrestricted product records.

Images are held under `MEDIA_STORAGE_DIR` (default `.local/media`), outside public static hosting. The API authorizes every request and strips EXIF/location metadata while generating WebP source/display/thumbnail variants. Back up this directory with the matching database snapshot; the restore drill verifies every referenced file. Photo ZIPs are limited to 64 MB compressed/256 MB expanded, 10,000 manifest rows, and 4 MB per photo. Keep SKU/manufacturer identifiers as text. New assets always require review; a photograph never creates a verified fitment record.

The signed Android installer is publicly distributed on GitHub; no public production Business/Shop server or real-company stock import is deployed. The Docker company-network/staff/receipt/encrypted-restore rehearsal has actually executed in CI; consult the exact-source results above and the live tracker. Private shop equipment/network acceptance and off-host recovery custody remain separate operational gates.
