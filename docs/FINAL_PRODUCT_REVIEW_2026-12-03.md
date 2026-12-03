# Four-perspective product review — 3 December 2026

This is a critical review by the implementation agent using actual code, measured tests and captured screenshots. It is not an independent human panel, physical-shop study or comparative world ranking. The [acceptance matrix](LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md) retains unresolved gates instead of treating visual polish as proof of operational readiness.

## Engineering, security and reliability

The existing two-application boundary remains: private Business and future public Shop use one authoritative backend/stock ledger. Company bootstrap, invitation activation, default MFA, scoped authorization, exact MAD arithmetic, bins, reservations and idempotency are preserved. This company's password-only policy follows the owner's explicit choice. No second owner was created. Core tests exercise unauthorized bootstrap, roles, repeated writes, competing stock operations and corrupted responses; the [fresh hardening run](CURRENT_HARDENING_2026-12-03.md) adds large-data search/import and database interruption evidence.

Reproducible defects already corrected and reverified include receipt print isolation, truncated-success recovery, older-WebView cancellation, native activity/idle lock coordination and immediate saved-copy logout revocation. The continuation closes the missing lint gate and protects redacted operational errors without altering domain behavior. Pinned dependencies, strict typechecking and all existing assertions remain in place. Actual encrypted recovery includes accounts, media references and Android keys; keys and credentials stay out of public evidence.

Remaining limits: physical devices, off-host key/archive custody, multi-hour network reliability, independent penetration testing and company privacy/accounting approvals are not inferred from automated success. A bundled APK minimum-SDK declaration does not certify every Android/WebView combination. WebKit emulation does not certify physical iPhones.

## Counter, inventory and warehouse work

The screen hierarchy follows the shop task: find a reference or scan, distinguish exact SKU/OEM and price/stock, reserve/confirm, then issue the saved receipt. Tests preserve cart/draft values across AR/FR/EN and interruptions. Receiving supports carton-to-piece conversion and multiple bins/conditions; quality-held stock is separated from sellable stock. Ledger and bin reconciliation is checked after concurrent/replayed operations. Unknown outcomes require recovery of the same operation, not a new sale.

The actual company is deliberately still empty: one active owner, no products/photos/balances/movements/sales at the verified checkpoint. Large synthetic AAA fixtures test capacity, not company ownership of those goods. Genuine opening stock, reference and image rights require factual inputs; employee invitations need approved identities and roles. A barcode-wedge test is not a physical scanner/printer/camera acceptance test.

## UX, information hierarchy and accessibility

Reviewed current application screenshots include the phone owner dashboard in all three languages, compact tablet dashboard, narrow part details and image gallery. The visible top language selector, consistent task navigation, exact reference isolation, price/quantity hierarchy, status labels and primary actions make the common path legible. Product upload, receipts, imports, staff, stock and sales also have functional screenshot/keyboard/axe coverage in the full suite. Responsive assertions cover 320/390 px and tablet/desktop widths; native saved-copy checks cover 320/390/768/1280 dp.

Automated axe checks found no violations in the executed scopes; incomplete/manual observations are retained. Professional language approval, screen-reader behavior on actual devices, bright shop lighting, large text and sustained counter use remain human/physical review items. Long phone history/detail pages can still require scrolling; the compact workspace is available. These are disclosed limits, not a claim of full WCAG certification or universal usability.

## Visual design and artistic direction

Warm ivory and sand surfaces, restrained champagne accents and dark green anchors create a coherent automotive workshop identity. Clear cards, generous controls and quiet original mechanical illustrations avoid making the daily stock task depend on decoration. The owner dashboard gives search, work actions and attention a stable order; the compact tablet mode keeps frequently used work close. The design does not use game-like pressure or hide quantities/risks behind animation.

The actual [Arabic dashboard](evidence/hardening-2026-12-03/premium-owner-phone-ar.png), [French dashboard](evidence/hardening-2026-12-03/premium-owner-phone-fr.png), [English dashboard](evidence/hardening-2026-12-03/premium-owner-phone-en.png), [compact tablet](evidence/hardening-2026-12-03/premium-owner-compact-tablet-fr.png), [narrow reference details](evidence/hardening-2026-12-03/part-reference-panel-phone-ar.png) and [gallery](evidence/hardening-2026-12-03/gallery-phone-fr.png) were reviewed. Their source is the complete Windows main verification before the subsequent scoped catalogue CSS fix; they are not concept mockups. The additional actual WebKit [320 px counter](evidence/hardening-2026-12-03/webkit-counter-320-ar.png), [upload draft](evidence/hardening-2026-12-03/webkit-product-draft-fr.png), [tablet dashboard](evidence/hardening-2026-12-03/webkit-dashboard-tablet-en.png) and [corrected catalogue](evidence/hardening-2026-12-03/webkit-catalog-fr.png) were inspected too. Hashes are in the [manifest](evidence/hardening-2026-12-03/artifact-sha256.json).

This review found a defect despite seven functional WebKit cases passing: catalogue table action buttons collapsed their text into near-single-character lines, stretching rows. The new regression reproduced it; a first partial fix was insufficient. The completed scoped CSS preserves action-label and part-identity widths while retaining horizontal table scrolling. All eight mobile WebKit cases subsequently passed, including twelve width/language layout measurements. The old failure screenshots are retained privately. This is why functional test counts alone were not treated as visual acceptance.

Photographs, generic diagrams and measured exact-reference drawings remain distinct. A generic filter/brake illustration is not manufacturer geometry or year-specific fitment evidence. Synthetic QA photos stay identified. The 447-type guide covers merchandise families, not every world SKU. No exact vehicle/year is invented from appearance. Further exact 3D work requires trustworthy dimensions, provenance and applicable rights.

## Disposition

The observed local defects have concrete fixes and scoped test evidence. No evidence supports a promise of 100% company readiness or number-one international quality. Local software, real shop operation and future catalogue/Shop completeness remain separate in the acceptance matrix. Continue real onboarding and approved stock/hardware verification without resetting the company or substituting fictional records.
