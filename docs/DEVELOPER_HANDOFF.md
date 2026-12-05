# Resume the existing task

Task: **Build trilingual AutoParts Business**. Project: **auto piece nidam**. Updated 5 December 2026. Read [status](PROJECT_STATUS.md), then [live tracker #22](https://github.com/salbatro-p/Auto-piece-nidam/issues/22). Preserve the existing repository; do not restart or replace it.

## Immediate continuation

1. Inspect `git status`, branch, HEAD and `origin/main`. Preserve uncommitted changes before editing. Baseline main is `8337fa6`; pending implementation checkpoint is `7c6f27f` on `codex/ci-session-setup`. Later documentation commits may follow; check the tracker/PR for the latest exact head.
2. Review these three bounded changes already saved, rather than reimplementing them:
   - `.github/workflows/company-network.yml`: install Chromium/system tools before owner authentication.
   - `scripts/company-browser-check.mts`: check the owner session before invitations; report safe status/domain-code diagnostics.
   - `apps/api/tests/integration.test.ts`: an idle owner must receive401/`SESSION_EXPIRED`, leave no invitation, and keep its old `last_seen`; a valid owner may invite.
3. Windows lint/typecheck/build/migrations and all 78 core/API cases passed on `1988089`, zero skipped/failed, including the new regression. Its company/staff/receipt/restore and mobile WebKit checks also passed. Do not repeat the historical 77 count as the current result. Finish all three workflows on the exact final PR head (including later docs commits); retain that source distinction.
4. Confirm the staff activation, role restrictions, AR/FR/EN receipt/company-name/amount checks and encrypted restore all execute. Keep the existing5min idle limit and default MFA. Do not mask a failure by retries, longer security timeouts or skipped assertions.
5. Merge only after final-head checks pass. Run/observe the full browser group on merged main, preserving the failed `8337fa6` run. Publish the exact final main SHA and actual results as the acceptance artifact promised by the matrix.
6. Update tracker #22 and append [the worklog](WORKLOG.md): commit/PR, executed commands/results, evidence links and remaining blockers. Reconcile original source copies safely. Do not call the business pilot complete from software tests alone.

## Existing workstation boundaries

| Location | Role |
|---|---|
| `D:/dipoo/autoparts-official-main` | Official installed source; main at the inspected checkpoint |
| Original project workspace on C | Same source history; preserve ignored local worktrees/checkpoints |
| `.local/business-android` under that C workspace | Existing isolated continuation worktree; branch above |
| `D:/dipoo/AutoParts-Nidam-Company` | Private actual company: database, media, configuration, launchers and keys |
| `D:/dipoo/AutoParts-Nidam-Backups` | Private encrypted archives; never Git |
| `D:/dipoo/AutoParts-Nidam-Tools/PowerShell7` | Verified stable tool runtime used by launchers/backup policy |
| `D:/dipoo/AutoParts-Nidam-Delivery-20261203-23` | Tested APK23, public-download checksum proof and guide |

These paths describe the existing workstation, not prerequisites for another developer. For a new machine, reproduce a disposable environment from [CONTRIBUTING.md](../CONTRIBUTING.md) and the checked-in workflows. Private company data/keys require a secure authorized transfer; they are deliberately absent from GitHub.

Configured company endpoints are desktop `https://127.0.0.1:4289`, API loopback4389, PostgreSQL loopback55454 and Android LAN gateway `https://192.168.1.72:4288`. The LAN address can change; verify it rather than copying it onto a new network. Initially stopped on 5 December, the existing Start path then brought all listeners online; current owner/dashboard/AR-FR-EN/logout and fresh scheduled-archive recovery passed. Availability depends on the host remaining on. Use existing **Open AutoParts.cmd** / **Stop AutoParts.cmd** and the [Windows guide](WINDOWS_COMPANY_GUIDE_AR.md); do not reinstall, activate the consumed owner invitation or seed the company.

## Preservation and security

- Before changing actual company operation, verify a current usable encrypted backup and restore into a new empty database/directory. Fresh 5 December scheduled recovery matched all 50 tables, five Android key objects, two protected passwords and restored owner access; private reports are `current-recovery-*.json` in the company directory. Keep the historical 3 December reports as well; neither is a backup of later records.
- A stopped 4 December backup process left a dead lock. On 5 December PID 26248 was confirmed absent, the lock was copied/hash-verified as `protection/run.lock.reviewed-20261205`, and the existing guarded `clear-lock` command checked the stored PID before clearing it. The original scheduled backup then exited 0 and its archive passed isolated restore. Review any future interruption afresh; never delete a live/unknown process lock or its temporary recovery work blindly. See [operations](OPERATIONS.md).
- Preserve `.env`, private configuration, media, original databases and ignored checkpoints. Existing dependency directories/junctions were retained before switching to separately verified dependencies. Never run `npm ci` through an unexplored shared junction.
- The current company's explicit password-only policy is intentional. Reuse the existing owner; keep default MFA and permission enforcement in standard deployments.
- Never publish databases, private photos, passwords, session cookies, invitation tickets, MFA seeds, signing/recovery keys or DPAPI files. APK updates must use the original protected signing identity and a higher version code; uninstalling removes the saved device copy.
- Do not extend authenticated session timeouts to make CI pass. The current problem is dependency installation after authentication, not a missing staff feature.

## Code navigation

Auth/session: `apps/api/src/auth.ts`. Staff/company operations: `operations.ts`, `setup-company.ts`. Stock transactions: `inventory.ts` and `stock-quality.ts`. Catalogue/media/fitment: API domain modules and `apps/business/src/operations.tsx`, `catalog-admin.tsx`. Shared languages: `packages/i18n`. Android: `apps/business/android`, build/test scripts and `tests/android`. Physical schema: `db/migrations`.

The [documentation index](README.md) links contracts, threat model, operating guides and dated evidence. [Issue #2](https://github.com/salbatro-p/Auto-piece-nidam/issues/2) retains the original UX review; current software progress must not be mistaken for completed physical-shop review.
