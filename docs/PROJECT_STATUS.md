# Project status — 5 December 2026

This is a dated checkpoint. [Tracker #22](https://github.com/salbatro-p/Auto-piece-nidam/issues/22) is the live continuation record; [the handoff](DEVELOPER_HANDOFF.md) gives the next action. A newer green result must name its exact SHA; do not silently replace the failure below with an earlier pass.

## Source and delivery

| Item | Verified checkpoint |
|---|---|
| GitHub main and both original local source copies | `8337fa6c65417a73f931d1af3f08e8ee9698d4ff`, merged [PR #21](https://github.com/salbatro-p/Auto-piece-nidam/pull/21) |
| Current continuation branch | `codex/ci-session-setup`, based on that main |
| Preserved pending fix checkpoint | `7c6f27fef55ddc453332a393acd46bf80e2a9709`; CI preparation/diagnostics and an added idle-owner invitation regression; validation not yet accepted |
| Schema | Additive migrations 001–018; no reset or new migration in the pending fix |
| Delivered Android | [Signed build 23](https://github.com/salbatro-p/Auto-piece-nidam/releases/tag/business-android-23), clean executable source `908b129e46a12608f6bc5fe5470469e0cd13d756` |
| APK SHA-256 | `23e5b2f0d3ef8ea2e394b927242a4abc6bcc1c1aea8f627cc5b49e97bdae72b7` |
| Existing company on 5 December | Services stopped at read-only inspection; previous healthy logs are dated 3 December, not current runtime proof |

## Implemented and verified scope

Private Business includes invited roles, owner setup, catalogue and rights-reviewed images, evidence-based vehicle compatibility, receiving/cartons/bins, reservations, sales/receipts, returns/quality/count approval, purchasing, imports, audit and AR/FR/EN. Inventory is authoritative in PostgreSQL. The owner's explicit company password-only policy is implemented; default MFA remains elsewhere.

| Gate | State | Evidence and boundary |
|---|---|---|
| Windows core/API on implementation `908b129` | PASS | 77/77, no skips; [results](evidence/android-23-2026-12-03/windows-quality.json) |
| Main `8337fa6` quality and browsers | PASS | [run 47160511384](https://github.com/salbatro-p/Auto-piece-nidam/actions/runs/47160511384); Chromium 38 and mobile WebKit 8; Linux skips the Windows-only scheduling case |
| Main `8337fa6` Android package validation | PASS | [run 47160511538](https://github.com/salbatro-p/Auto-piece-nidam/actions/runs/47160511538) |
| Main `8337fa6` company-network/staff/restore rehearsal | FAIL | [run 47160511385](https://github.com/salbatro-p/Auto-piece-nidam/actions/runs/47160511385); owner session idle during tool installation; downstream restore step skipped |
| Signed APK23 native checks and full journey | PASS | 19 native checks +84 recorded checkpoints; [results](evidence/android-23-2026-12-03/results.json). Android 14/WebView 113 emulator; not the actual phone |
| 100k-product/1m-fitment performance, pool pressure, interrupted import and database crash | PASS | [bounded synthetic hardening](CURRENT_HARDENING_2026-12-03.md); excludes WAN/physical-device timing |
| Actual scheduled archive and isolated restore on 3 December | PASS | [all 50 tables, keys and restored owner access](evidence/android-23-2026-12-03/operations.json); same-host proof, no original inventory writes |
| Pending CI fix and new regression | NOT TESTED | Check live tracker for execution on the exact continuation head |
| Physical shop devices and professional terminology/accessibility approval | NOT TESTED | No emulator/key-count result substitutes for these |
| Genuine stock/staff/approved media, accounting and off-host custody | BLOCKED | Requires factual company inputs and operational review |
| Public Shop Phase 2 | NOT TESTED | Unreleased separate application boundary |
| Complete world catalogue / exact manufacturer geometry | BLOCKED | Licensed reliable data and geometry are not supplied by synthetic fixtures |

## Confirmed current failure and bounded fix

In the failed main rehearsal, the last successful session check was **17:17:57 UTC** and the invitation attempt failed at **17:28:26 UTC** on 3 December: a 10m29s gap while browser/system tools installed. Server authentication rejects sessions idle over 5 minutes. The pending fix installs those tools before authenticating, validates the owner session before the staff scenario, and emits only safe HTTP/domain error codes. The new isolated API regression requires an expired owner invitation to fail with `SESSION_EXPIRED`, with no invitation created, while a valid owner still succeeds. Authentication timeout, MFA and existing receipt assertions are unchanged.

## Readiness boundary

The last verified actual-company checkpoint had one active owner and zero products/media/balances/movements/sales. Do not invent stock or create another owner. Full shop adoption and a universal handset/world-number-one claim are not accepted. No cloud-hosting decision is required to finish local engineering; no public inventory server has been deployed.
