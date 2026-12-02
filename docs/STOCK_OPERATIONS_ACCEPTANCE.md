# Receiving, stock inspection and Windows protection

This release continues the private Business application on its existing PostgreSQL inventory. Migration 017 adds return-to-bin allocations and lookup indexes. It preserves earlier receipt documents, sales, stock movements and bin movements.

| Workflow | Operator behaviour | Acceptance evidence |
|---|---|---|
| Supplier delivery | Enter the delivery reference once. Add each SKU, ordered pieces or cartons, condition and destination shelf. Review all lines before posting. A partial purchase stays open until all quantities arrive. The existing company-wide duplicate-reference rule still applies. | The API regression checks rollback of an invalid line, mixed pack sizes, shelf quantities and the remaining order quantities. The browser regression switches AR/FR/EN during review and recovers a committed delivery after a lost response. |
| Stock inspection | Warehouse staff can hold available pieces on the selected shelf. An approver can release inspected pieces or mark them damaged. The decision records the reason, actor, quantity, warehouse and shelf. | The quality regression tests concurrent decisions, reservation protection, permissions, request replay and both warehouse and bin reconciliation. |
| Pending customer return | The recorded pieces remain assigned to the return. A manager can record a physical check when historical records do not establish the current shelf. | Fixtures include an ambiguous return that shares stock with a second return whose recorded shelf is known. Both allocations must reconcile independently. |
| Owner overview | Open the 90-day stock section to see the count and up to five SKUs. A reference qualifies when the selected warehouses held sellable stock at the start of the window, have available units today and recorded no sale of that reference since the start. The screen explains when there is insufficient history. | The aging regression covers a recent sale, new stock, fully reserved stock and a sale in a different warehouse. |
| Windows protection | The operator chooses a certificate and archive location, runs a backup, restores a trial copy, reviews the schedule and then enables it on the chosen host. Status and the local journal show an overdue backup or a warehouse/bin discrepancy. | Six Windows protection tests exercise success, failure, stale or damaged backup, reconciliation alerts, overlapping runs, path checks and schedule planning. The test scheduler does not register a permanent task. [Windows guide](WINDOWS_COMPANY_GUIDE_AR.md) |

## How to verify the release

Run the quality and company-network workflows on the exact revision being considered. On Windows, use a new PostgreSQL cluster, an isolated media directory and generated test credentials. Run type checking, a production frontend build, migrations, core/API tests and the full Chromium suite. A production frontend build is required to exercise the installed offline shell. The stock screens are checked at 320, 390, 1024 and 1440 CSS pixels in all three languages. See the [release verification and full test records](https://github.com/salbatro-p/Auto-piece-nidam/pull/17).

## Field acceptance

The [stock screen contact sheet](evidence/stock-operations-2026-12-02/contact-sheet.jpg) covers both workflows in every locale and viewport. The [image manifest](evidence/stock-operations-2026-12-02/matrix.json) preserves the full-resolution image hashes. On the 320 px Arabic delivery review both references, the two destinations and the 13-piece total are readable. On the French phone inspection screen the selected shelf shows three pieces available for a hold and one protected for a return. The current inspection form also displays the complete selected SKU in a wrapped field, independently of the search query. The operator scrolls inside the narrow inspection form to reach its action.

Use the [local Phase 1 matrix](LOCAL_PHASE1_2026-11-22.md) and [counter usability report](COUNTER_UX_ACCEPTANCE_2026-11-26.md) for installation, protected owner onboarding, roles and actual receipt examples. The [180-screen record for the November 27 main release](evidence/main-2026-11-27-b0e7ed7/matrix.json) identifies its own source revision. Each subsequent release has its own browser results.

The shop pilot requires an employee to receive and sell real stock on the intended tablet, check a printed receipt and reconcile the shelf. Professional terminology approval, the shop's opening count, tax settings and a restore using the shop's independently held backup remain field gates. Public Shop, customer checkout and worldwide licensed imagery/fitment coverage have separate release requirements.

## Local acceptance matrix · 2 December 2026

| Gate | Result | Observed evidence |
|---|---|---|
| A · Windows release build and migrations | PASS | Type checking, production frontend build and migrations 001–017 succeeded in a new PostgreSQL cluster. |
| A · Core and API regression | PASS | The isolated Windows run passed 67 of 67 checks. The log SHA-256 is `c55d367f374df355585d6787bcc75391e9076dc6465706f5b3a077e6dd976295`. |
| A · Browser regression and stock screens | PASS | 35 of 35 Chromium tests passed in 661 seconds, with no skips or retries. The browser report SHA-256 is `40088213baed41f8dc2d47084ee6c23fb6c29dd9590bc0672de5cf7403e944d9`. The report records the candidate test run before the additional purchase-order selector assertion. The exact final revision and its checks are recorded on [pull request 17](https://github.com/salbatro-p/Auto-piece-nidam/pull/17). |
| A · Translated operations | PASS | Dictionaries compiled in all three locales with 691 keys per locale and coverage of 50 backend error codes. The delivery and stock-inspection screens were exercised at four widths per language. |
| A · Protected backup and local restore | PASS | Separate restored training and demo snapshots matched their 49 tables and one sequence. Training had 10,729 products and three media files. Demo had 55 products and 2,844 media files. Both restored ledgers reconciled. |
| A · Frontend rollback with retained migrated inventory | PASS | A separate company clone started on migration 016 and the previous frontend. A receipt posted three units. Migration 017 preserved the owner session. A two-line receipt produced balances of 5 and 2. The previous frontend then sold one unit for 42.55 MAD against the upgraded backend. Both warehouse and shelf ledgers reconciled at 4 and 2. The reactivated frontend reopened the same receipt with its original total and timestamp. Rehearsal report SHA-256 `4245baa4300e1d9d69d8a103ce950683521c07f469b48f1fe79914f8a56856b5`. |
| B · Company deployment, off-host recovery and devices | NOT TESTED | The local backup automation was exercised with isolated tests. Selection of a permanent host and independent key custody belong to the shop. Physical tablet, barcode scanner, printer, employee timing and daylight readability require the shop pilot. |
| B · Linguistic and accounting sign-off | NOT TESTED | The human-review register records 0% professional approval. The company still needs to approve its terminology, opening balances and tax configuration. |
| C · Public Shop checkout and payment | NOT TESTED | Separate Phase 2 release. |
| C · Licensed worldwide fitment and exact model imagery | BLOCKED | Further coverage requires identifiable references, usable source rights and verified model/engine/year evidence. The training references are synthetic. |
