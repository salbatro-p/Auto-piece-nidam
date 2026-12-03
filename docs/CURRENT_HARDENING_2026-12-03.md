# Current local hardening — 3 December 2026

These are executed measurements from the existing application, not new stock for the company. The main application at `4957e8c3cd197a8f31e44230292b2bb4a687699c` has the same Business/API/domain source as signed APK source `6bbe6565cfdeddc64556ead09a82c28c39a7a4ce`. The later source-check changes at `ac0a737544f060886980b49d3a3eb250b02c5075` affect tooling and protected recovery errors, not inventory or authentication architecture. See the [local acceptance matrix](LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md) for separate software, company-pilot and future-Shop gates.

## Fresh representative workload

A new disposable PostgreSQL 18.4 cluster on Windows ran **100,000 fictional products, 10,000 fictional vehicles, 1,000,000 synthetic fitments and three warehouses**. Existing company and historical benchmark databases were not reused or reseeded. Node 24.16.0, i7-8850H, 12 logical CPUs, approximately 32 GiB RAM; pool maximum 30 with eight prepared connections. PostgreSQL fsync, synchronous commit and full-page writes stayed enabled. Measurements use Fastify injection with real SQL; they exclude TCP, WAN, physical-phone and cold operating-system-disk latency. Thirty generated texture images test bounded thumbnail retrieval; they are not licensed SKU photographs.

| Scenario | Requests | p95 ms | p99 ms | Result |
|---|---:|---:|---:|---|
| Exact SKU, initially unprimed application cache | 1,000 | 8.54 | 18.99 | PASS |
| Exact SKU, warm set | 1,000 | 13.48 | 20.44 | PASS |
| Vehicle variant filter | 500 | 27.75 | 34.97 | PASS |
| Product and stock | 1,000 | 12.85 | 16.63 | PASS |
| Stock receipt writes | 400 | 13.62 | See JSON | PASS |
| Owner dashboard | 20 | 267.65 | See JSON | PASS |
| Product list and bounded thumbnails | 40 | 223.30 | See JSON | PASS |

All seven original targets passed; warehouse/bin reconciliation stayed balanced. [Full measurements](evidence/hardening-2026-12-03/performance.json), [execution and disk reserve](evidence/hardening-2026-12-03/load-execution.json). The test retained at least 2,102,566,912 free bytes during this workload. Completed disposable clusters were compressed only after shutdown; these timings were measured before that storage compression.

## Pressure, import and interruption

| Gate | Actual result | Evidence |
|---|---|---|
| Five-minute pool-pressure run | 3,000/3,000 HTTP 200; p95 271.64 ms; p99 606.76 ms; peak RSS 248.68 MiB; maximum 30 connections and 221 queued acquisitions; queue drained after each burst and at finish | [pool-soak.json](evidence/hardening-2026-12-03/pool-soak.json) |
| Duplicate stock receipts | 150 logical receipts, exactly 150 movements and +150 units despite concurrent duplicate submissions; inventory and bins balanced | Same pool evidence |
| Actual chunked import and worker restart | 100,000 unique products; worker forcibly killed after the committed 50,000 checkpoint; fresh worker completed exactly 100,000; 48,916.49 ms total; worker RSS 248.18 MiB and API RSS 323.46 MiB | [import-resumption.json](evidence/hardening-2026-12-03/import-resumption.json) |
| Reads during import | 131 reads; p95 24.33 ms; maximum 65.11 ms | Same import evidence |
| Invalid-file preview | Separate 100,000-row preview rejected duplicate/formula/invalid-VIN cases; created zero products | Same import evidence |
| Database crash inside stock transaction | Paused after balance update before ledger insert; immediate stop; crash recovery 2,340.39 ms; initial HTTP 500 expected; ten identical retries applied one +10 receipt, from 4 to 14, ledger 14 | [database-restart.json](evidence/hardening-2026-12-03/database-restart.json) |

The import is the actual backend staging/validation/worker path, not a claim of rendering a 100,000-row spreadsheet on a phone. Five minutes is not a multi-hour soak. The crash drill used a separate temporary database; 2.34 seconds is not a guaranteed company disaster-recovery time. [Follow-up execution](evidence/hardening-2026-12-03/reliability-execution.json).

## Source and operational checks

Additional operational finding: the actual scheduled task returned backup failure although the same worker succeeded in the interactive shell. A separate scheduled diagnostic, logging only tool availability, confirmed `pwsh` returned ENOENT while PostgreSQL, tar and OpenSSL were available. PowerShell existed only in the interactive application's runtime path. The fix adds a validated optional absolute `powershell` policy path; new Configure captures it, and recovery accepts `POWERSHELL_BIN`. Existing policies remain readable. Targeted Windows protection tests passed 8/8, including path validation and compatibility. Actual scheduled execution with the pinned path and its isolated restore must be verified after applying the tested source/configuration; successful manual execution alone does not close this finding.

The previously missing lint command now checks the source using pinned ESLint dependencies. Existing locked dependency versions were preserved. Lint complements strict TypeScript and executable tests; it is not a formatting policy or complete dead-code analysis. CI runs it before typechecking.

The correctness review moved the generated recovery staging-directory boundary check before its task executes, preserved deliberate redaction of private parser errors, and added a regression proving malformed private protection state cannot expose parser contents through an error cause. No company account, MFA default, database or stock behavior was replaced.

Windows isolated verification on `ac0a7375`: **75/75 core/API tests, zero skipped/failed**, 167,051.86 ms; lint, typecheck, production build and migrations 001–018 passed. [Execution](evidence/hardening-2026-12-03/windows-quality.json). The first private verification copy omitted the blueprint workbook and failed one fixture lookup (74 pass, one ENOENT); after including that existing required fixture, the entire 75-test group passed. The failure is retained privately and is not counted as successful. Assertions were not relaxed.

The actual company was encrypted and restored into another empty database/directory after the recovery guard change. Nine business tables matched, five Android certificate/key objects matched, two protected passwords were recoverable, restored owner login passed, and the original inventory remained untouched. Archive SHA-256: `831fd4c5e4bfe87018d7957a962cbea69d86a1de461d23bbfcae8da0bfa8cb12`. [Sanitized recovery result](evidence/hardening-2026-12-03/company-recovery.json). This remains a same-host drill; off-host archive and recovery-key custody are outstanding.

The signed APK, checksum and Arabic startup guide were downloaded anonymously from the [official release](https://github.com/salbatro-p/Auto-piece-nidam/releases/tag/business-android-21). All downloaded bytes matched the tested files. [Download verification](evidence/hardening-2026-12-03/public-downloads.json), [evidence hashes](evidence/hardening-2026-12-03/artifact-sha256.json). No public inventory server was deployed.

The additional phone review ran WebKit 27.2 with mobile/touch semantics. Seven existing workflows passed initially, but actual screenshots exposed catalogue rows inflated by over-shrunk inline-flex controls. A new layout regression first failed, including an incomplete first CSS attempt. Scoped nowrap action labels and a 200 px minimum part-identity control fixed the defect without hiding content. The complete expanded **8/8** group then passed in 166,944.258 ms, including twelve width/language layout combinations and no skipped/flaky cases. [Phone results](evidence/hardening-2026-12-03/phone-results.json), [layout results](evidence/hardening-2026-12-03/catalog-table-layout.json), [actual corrected screenshot](evidence/hardening-2026-12-03/webkit-catalog-fr.png). These are emulated engine/workflow checks, not physical iPhone acceptance. The scoped CSS change does not alter the earlier backend load-test paths.

Final-head expanded Chromium and CI results must be checked separately before merge. APK-21 results remain pinned to its original source; a replacement package must be built and verified after this CSS change. This report never infers a later executable pass from an earlier commit.

An additional direct APK inspection found Windows `aapt2 -A` stored nested asset names with backslashes. A new actual Android AssetManager check failed against build 22: the bundled HTML/JS/CSS could not be opened locally. The earlier online-dashboard journey had used the server fallback and therefore did **not** prove the bundled interface was readable. Native encrypted saved browsing remained separately functional. Build 22 is not published. Packaging now adds assets using JAR's portable ZIP paths, validates the actual archive before signing, and adds a direct on-device bundle-read gate. These stronger checks must pass in a fresh signed replacement; the earlier 18/85 counts do not supersede this finding.

## Final implementation verification

Implementation `908b129e46a12608f6bc5fe5470469e0cd13d756` passed Windows **77/77** core/API cases, lint/typecheck/build, all **38 Chromium** and **8 mobile WebKit** CI cases, Android compilation/signature/asset validation and company-network rehearsal. Signed build **23** passed **19 native checks**, including direct Android-readable bundle assets, and the fresh full **84-point** journey. One optional tab tap was unnecessary because the offline tab was already selected; all functional/security assertions stayed. [Current results and exact checks](evidence/android-23-2026-12-03/results.json), [source CI](evidence/android-23-2026-12-03/source-ci.json), [Windows execution](evidence/android-23-2026-12-03/windows-quality.json). The [public build23 files](evidence/android-23-2026-12-03/public-downloads.json) were downloaded anonymously and matched the tested bytes. Historical build21 has an explicit correction notice; build22 was not published.

The actual original Windows scheduled task now succeeds with the pinned tool. Its archive was restored to a new empty database/directory and **all 50 public tables** compared as exact row text before restored-owner login. Five Android key/certificate files and two protected passwords matched. Original inventory stayed untouched. A stable signed PowerShell runtime was copied and all 658 files verified; original launchers/policy and the old dependency junction/target are retained. Restricted-PATH stop/start/status, actual owner login, all three preferences and logout passed. [Sanitized operational record](evidence/android-23-2026-12-03/operations.json).

The separate final documentation-head checks and merged-main browser run remain mandatory. Their post-run evidence is linked from the [acceptance matrix](LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md); current implementation passes do not predeclare those later results.
