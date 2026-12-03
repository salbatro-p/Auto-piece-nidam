# Local Phase 1 acceptance — 3 December 2026

This report continues the existing application; no company reset, reseed or replacement was performed. Business and the future Shop share the authoritative API and inventory ledger. Shop Phase 2 and a complete licensed global catalogue are not delivered by this release.

## Evidence and release boundary

Tested application source on main: `6bbe6565cfdeddc64556ead09a82c28c39a7a4ce` ([PR 19](https://github.com/salbatro-p/Auto-piece-nidam/pull/19)), migration 018. Both original Windows working copies were fast-forwarded with clean source states; ignored company databases, media, configuration and prior worktrees were preserved. Later documentation/test-harness changes do not change the APK application source. Earlier reports remain historical, not proof of the current executable.

- **Final Windows main verification:** 74/74 core/API tests, 168,893.5255 ms; **37/37 Chromium browser tests**, 698,110.419 ms, zero skipped, unexpected or flaky. Private run identifier: `isolated-1796290207745`. Typecheck, production build and migration 001–018 passed; only the disposable database was demo-seeded and it was stopped after the run. The group includes both actual committed-sale response-loss variants, native activity/idle locking, stock quality/bins, staff scope, multilingual drafts, images and accessibility. The earlier 74+3 targeted candidate run is retained as diagnostic history.
- Earlier complete Windows branch run: 72 core/API and 35 browser tests passed, `isolated-1796262300429`. It predates the last client fixes and is not the final-main run.
- **Final signed native build 21**, clean main source `6bbe6565cfdeddc64556ead09a82c28c39a7a4ce`: 18/18 native device checks; complete 10,729-record reference search 3,190 ms under its five-second bound. The full HTTPS/network/UI journey passed 85 checkpoints, 293,791 ms including 230,167 ms download: 10,730 **synthetic** products, zero vehicles, three saved receipts and one explicitly permitted synthetic photograph. This is not evidence for 10,730 photographs or verified real-world vehicle compatibility. [Machine results and accessibility observations](evidence/release-2026-12-03/results.json), [artifact hashes](evidence/release-2026-12-03/artifact-sha256.json).
- Native radio-off checks assert Android has no active network. AR/FR/EN at 320, 390, 768 and 1280 dp, 48 dp native buttons, saved product/photo/receipt views, password unlock, reconnect, per-user locale synchronization, older-WebView cancellable search, actual UTF-8 export, actual nonblank printed PDF and immediate logout revocation all passed. APK SHA-256: `c21f5a5fc3dee2c72a11f23fdbee4a5b93449720ecc7802e51ff8e2820f3e4c5`; 403,375 bytes, minimum Android 8/API 26, target API 34. Actual execution was Android 14/API 34 with WebView 113; other devices/OS versions are not certified. APK signature v2/v3 verified, signer SHA-256 `dd94ff69b2512be7ae87b169e9f7644e1400165c9d68f7065971f60ec1f05bd4`.
- The first build-21 full attempt failed at PDF filename selection: the harness clicked the spooler button before layout was ready. That attempt is **not** counted as a pass. Test-harness commit `a214ce9d51ce5b2dca24b733b08749294444cc3f` waits for a visible **enabled** print action; it retains the actual-file, rendered-text and logout assertions. The same unchanged signed APK then passed both a 58,792 ms UI-only diagnostic and the complete fresh-download journey above. No application/authentication/security checks were removed to obtain a pass.
- Actual company encrypted backup `company-android-1796286613842.cms`, SHA-256 `24073a610ab04eb88f3f1c06e89efa4b28029d89f22b9be802fb46ce62545f7e`: restored to a new database/directory; nine business tables compared exactly, five Android key/certificate objects matched, two protected passwords recovered, restored owner login passed. The original database was untouched.
- **After the actual company update to migration 018:** backup `company-android-1796290338685.cms`, SHA-256 `d872023bfe4adb91a8ca169866306aca1410e66fa36479be5dfa191ce3fd3807`, passed the same isolated restore/table/key/password/login comparison. A separate actual-owner login/dashboard/logout smoke check passed with zero inventory writes. Gateway trust/host/origin/anonymous-access checks all passed on the running updated company. Scheduled backup/check tasks reported exit 0; reconciliation reported zero inventory/bin differences.
- Final-main browser locale observations: 66 switches, mean 125.405 ms and maximum 254.247 ms, including automation round trips. The 1,000-row image batch finished in 147,805.1842 ms, peak process RSS 256.918 MiB under its 512 MiB test bound; interrupted restart/replay preserved stock. These are measured synthetic-workload results, not an SLA for every shop/device/catalogue.
- GitHub checks on the same main application commit: [quality run](https://github.com/salbatro-p/Auto-piece-nidam/actions/runs/47076573732), [Android compilation/signature run](https://github.com/salbatro-p/Auto-piece-nidam/actions/runs/47076573701), [company network/staff/restore rehearsal](https://github.com/salbatro-p/Auto-piece-nidam/actions/runs/47076573549) all succeeded. Linux quality ran 73 core/API cases with one explicit Windows-only scheduling test skipped, plus 37 browser cases. The Windows run above executed all 74 without skips. Android CI compilation is distinguished from the locally executed device checks.

## A. Local software gates

| Gate | Status | Executed evidence / limit |
|---|---|---|
| Preserve source and company data | PASS | Separate Git worktree/branch; encrypted backup and isolated restore; no original seed/reset |
| Fresh company and first owner, staff lifecycle, roles | PASS | Existing company network rehearsal and API suite; restricted application database role; unauthorized bootstrap rejected |
| Owner password-only request | PASS | Explicit company policy, actual owner activated; default MFA for other deployments preserved |
| Product, image rights, reference, bins, receipt, sale and ledger | PASS | Core/API and earlier complete browser suite; final main rerun required below |
| Lost-response recovery and MAD/timestamp integrity | PASS | Both actual committed-sale transport loss and truncated JSON replay; one sale, original amount/date; integer arithmetic tests |
| Receipt printing | PASS | Receipt rendered outside the hidden workspace; actual Android PDF saved, rendered and visually inspected; company, sale ID and MAD 42.55 present |
| Language and RTL state preservation | PASS | Browser locale/session/draft checks; native offline and connected locale tests; full suite rerun recorded separately |
| Encrypted offline browsing and logout revocation | PASS | AndroidKeyStore/AES-GCM tamper and row substitution checks; interrupted staging preserves complete copy; logout blocks access before disk deletion |
| Media permission offline | PASS | Explicit opt-in default false, expiry and credit checked; no licence inference from online display permission |
| HTTPS gateway restrictions | PASS | Trusted company CA accepted; wrong host/origin/missing write origin rejected, anonymous stock 401, unknown CA rejected |
| Dependency scan | PASS | `npm audit --audit-level=high`: zero reported vulnerabilities on 3 December; not a penetration-test certificate |
| Final complete Windows browser group on main | PASS | Clean main `6bbe6565`; 74 core/API and 37 browser cases; zero skipped, failed or flaky; isolated run recorded above |
| Final main signed APK including old-WebView search | PASS | Signed build 21 from clean `6bbe6565`; native 18 checks and full journey 85 checkpoints, including actual CSV/PDF files and logout revocation; harness retry disclosed above |

The listed automated/local technical gates in A passed for this application source and these test workloads. This is not a claim of 100% real-company readiness. Gates retain their actual scope; automated accessibility checks report zero detected violations while preserving incomplete/manual-review observations in the evidence, and are not complete WCAG certification. Translation coverage is 692 keys per locale and 50 backend domain error codes with no missing entries; professional translation approval remains NOT REVIEWED (0%), rather than being inferred from key coverage.

## B. Company/private-network pilot gates

| Gate | Status | Remaining decision or physical evidence |
|---|---|---|
| Actual company identity and valid owner | PASS | Auto pièce Nidam; one active owner; restored-account login verified without disclosing credentials |
| Genuine opening inventory | BLOCKED | Actual company has zero products, photos, balances and sales. Supplier references, real counts and lawful images must be provided and independently approved. Synthetic QA stock is never imported as company stock |
| Dedicated host and LAN | BLOCKED | Shop machine not chosen; DHCP reservation, private firewall rule and real phone/tablet reachability require shop setup. No cloud hosting is required for LAN use |
| Owner phone/tablet, scanner, camera and shop printer | NOT TESTED | Emulator is Android 14 / WebView 113, not the actual devices or printer. Physical counter speed and readability in shop lighting remain unverified |
| Accounting/tax approval | BLOCKED | Configure company tax/legal identity and obtain accountant approval before treating the receipt as an approved fiscal document; unconfigured warnings remain visible |
| Off-host backup and separate recovery-key custody | BLOCKED | Same-machine encrypted backup/restore passed. Copying archives and independent recovery credentials off the computer and testing another host remain necessary |

## C. Future scope

| Gate | Status | Boundary |
|---|---|---|
| Public Shop Phase 2 | NOT TESTED | Separate future application, shared backend; not published |
| Every brand/year/SKU and exact 3D geometry | BLOCKED | Requires reliable licensed source data and measured manufacturer-specific evidence. The bundled 447-type taxonomy is a classification guide, not a worldwide stock catalogue or fitment proof |
| National/world number-one ranking | NOT TESTED | No independent comparative study or real shop usability study supports such a claim |

## Operating and recovery path

Use [the Android owner guide](ANDROID_BUSINESS_AR.md) and [Windows company guide](WINDOWS_COMPANY_GUIDE_AR.md). The actual private company uses the existing `Open AutoParts.cmd` / `Stop AutoParts.cmd`; the final APK uses the same company server and account. No new owner is created. Never put account passwords, activation tickets or recovery/private signing keys in Git or chat.

The APK bundles the Business interface and the product-type guide. With the shop server reachable on LAN, business operations do not depend on WAN internet. Away from the server, a completed encrypted saved copy supports browsing; new sales and inventory changes require the authoritative server. Offline stock is explicitly dated and is not promised current. No offline sale queue is silently created.

Rollback: keep the verified encrypted archive and prior source commit. Stop the owned services; restore into a **new empty database and new directory**, using the documented protected recovery process, and verify table/media hashes and owner access before redirecting the service. Do not restore over the live company, delete accounts or run demo seed. APK updates require the same protected signing key and a higher version code; uninstalling deletes the device snapshot. Never downgrade code against a newer schema without compatibility verification.

## Engineering, shop workflow, UX and visual review

The review found and fixed actual reproducible defects: print CSS hid the receipt; a truncated successful response could lose recovery state; old Android WebView lacked AbortSignal.any; native active work could trigger the web idle lock; logout could expose a saved copy while disk deletion was pending. Regression checks were added without weakening stock, authorization, TLS or MFA defaults.

The reviewed visual direction uses warm ivory, champagne and dark green, a visible three-language control, clear action hierarchy and quiet mechanical illustration. Saved quantities and dates remain explicit. Native offline cards prioritize name, reference, price and recorded stock, with 48 dp controls. Screenshots are QA fixtures and must not be mistaken for real company stock. The review was performed by the implementation agent, not an independent human panel; it does not establish universal usability or artistic ranking.
