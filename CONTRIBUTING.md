# Contributing to the existing application

Read [the developer entry point](docs/START_HERE.md), [current status](docs/PROJECT_STATUS.md) and [live execution tracker](https://github.com/salbatro-p/Auto-piece-nidam/issues/22) first. Keep the Business/Shop boundary and single authoritative inventory backend.

## Safe working copy

Inspect status/HEAD/remote before editing. Preserve uncommitted work; use an isolated branch/worktree (`codex/` prefix for Codex work). Record a recoverable source checkpoint and verify database/media/configuration backups before changing actual company operation. Never reset/drop/reseed a company, delete accounts or overwrite its environment. Private configuration, media and keys remain outside Git.

Existing company owner activation/password-only access already works by explicit owner choice. Reuse that account; keep standard MFA and authorization. Continue a documented failed gate rather than rebuilding implemented workflows. Do not request cloud hosting as a prerequisite for local engineering.

## Disposable development and test environment

Use a fresh checkout, Node 24.16.x, PostgreSQL 18 and its binaries on PATH; Windows operation requires PowerShell 7 and backups require OpenSSL 3. Run `npm ci` in the fresh checkout. The [README demo setup](README.md#start-an-isolated-developer-demo-on-windows) generates private demo configuration and synthetic credentials. Never point the following commands at the actual company database or web address.

```powershell
npm run lint
npm run typecheck
npm run build
npm test
npx playwright install chromium webkit
npm run test:e2e
npm run test:phones
npm audit --audit-level=high
```

`npm test` uses the disposable local configuration and creates its own isolated API test database. Browser tests intentionally change synthetic fixture records. Build/start the demo API and preview before browser tests. On Linux, Playwright system packages may be needed (`--with-deps`); install those before authenticating, so setup does not outlive the application's idle-session limit.

The checked-in workflows are reproducible reference environments:

| Workflow | Scope |
|---|---|
| `.github/workflows/quality.yml` | Fresh disposable PostgreSQL, lint/types/build/core/audit, full Chromium and separate mobile WebKit group |
| `.github/workflows/company-network.yml` | Fresh company, TLS/MFA, persistence restart, staff/receipt languages and separate encrypted restore |
| `.github/workflows/android.yml` | Disposable CI signing identity, compile/signature validation and actual portable-asset validation; not physical-device execution |

Company install/start/stop/update/recovery instructions belong to [the Windows guide](docs/WINDOWS_COMPANY_GUIDE_AR.md) and [network handoff](docs/SHOP_NETWORK_HANDOFF.md). Use their new-empty-directory guards for a fresh company. `db:seed` is for a disposable demo only; its company guard must remain enforced.

## Change and review expectations

- Keep transaction/idempotency/ledger/bin/RBAC protections. Test stock changes with races and response-loss cases, not only a happy path.
- Keep AR/FR/EN and RTL, including validation/receipts/notifications. Locale switching must preserve drafts, upload objects, carts, sessions and business values.
- Keep photographs, generic illustrations and measured/reference-specific geometry distinct. Do not infer vehicle fitment or reuse rights from an image's appearance.
- Use additive migrations; a code rollback does not imply a safe schema/data downgrade.
- Add meaningful regression coverage for a reproduced defect. Never weaken assertions, MFA, permissions, TLS or session limits to obtain green CI.
- Use Conventional Commits. PR descriptions state the concrete behavior, files changed, exact validation/evidence and operational/rollback limits. Merge only after checks pass on the final head; verify the requested merged-main group separately.

## Record progress for the next developer

Update tracker #22 with the exact commit/PR/run result and next action. Append significant changes and failures to [WORKLOG.md](docs/WORKLOG.md); refresh [PROJECT_STATUS.md](docs/PROJECT_STATUS.md) and the handoff when the continuation point changes. Keep dated evidence tied to its source. Do not mark unrun/manual/device gates PASS or publish passwords/tokens/keys in logs, screenshots or issues. The outstanding company pilot and public Shop/global-data scope stay separate from local software checks.
