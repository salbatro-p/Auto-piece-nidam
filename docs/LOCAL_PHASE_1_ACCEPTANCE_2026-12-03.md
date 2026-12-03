# Local Phase 1 acceptance — 3 December 2026

This report continues the existing application; no company reset, reseed or replacement was performed. Business and the future Shop share the authoritative API and inventory ledger. Shop Phase 2 and a complete licensed global catalogue are not delivered by this release.

## Evidence and release boundary

Application source candidate: `473833db627cb3bee75f22f3c41a6d6ae250a42e`, migration 018. The final main run and signed APK must be recorded in the release evidence before aggregate local acceptance is declared. Earlier reports remain historical, not proof of the current executable.

- Windows candidate verification: 74/74 core/API tests, zero skipped; three targeted browser cases passed (transport loss, truncated successful JSON after a committed sale, native activity versus genuine idle locking). Private run identifier: `isolated-1796289245147`.
- Earlier complete Windows branch run: 72 core/API and 35 browser tests passed, `isolated-1796262300429`. It predates the last client fixes and is not the final-main run.
- Native build 19, clean source `1d97202acd0fa9ebbd8f6bf4438386117b6680af`: 18/18 device tests, then a full real-HTTPS network/UI run passed. 10,730 **synthetic** products, zero vehicles, three saved receipts and one explicitly permitted synthetic photograph; complete download 229,902 ms, full run 294,342 ms. This is not evidence for 10,730 photographs or verified real-world vehicle compatibility.
- Native radio-off checks assert Android has no active network. AR/FR/EN at 320, 390, 768 and 1280 dp, 48 dp native buttons, saved product/photo/receipt views, password unlock, reconnect, per-user locale synchronization, actual UTF-8 export, actual nonblank printed PDF and immediate logout revocation all passed. Latest release evidence will supersede these build-19 timings.
- Actual company encrypted backup `company-android-1796286613842.cms`, SHA-256 `24073a610ab04eb88f3f1c06e89efa4b28029d89f22b9be802fb46ce62545f7e`: restored to a new database/directory; nine business tables compared exactly, five Android key/certificate objects matched, two protected passwords recovered, restored owner login passed. The original database was untouched.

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
| Final complete Windows browser group on main | NOT TESTED | Candidate targeted tests do not substitute for this gate; record exact commit and results in release evidence |
| Final main signed APK including old-WebView search | NOT TESTED | Build and full native run required; candidate 19 predates the portable cancellation fix |

Aggregate A is not declared complete while either final gate is NOT TESTED. Gates retain their actual scope; automated accessibility checks are not complete WCAG certification.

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
