# Developer entry point

This is the existing **Build trilingual AutoParts Business** task in **auto piece nidam**, not a starter project. Repository: [Auto-piece-nidam](https://github.com/salbatro-p/Auto-piece-nidam).

## Read in this order

1. [Current status](PROJECT_STATUS.md): exact source/release checkpoints, passed evidence and known failed gate.
2. [Developer handoff](DEVELOPER_HANDOFF.md): the next reproducible action and protected local environment boundaries.
3. [Live execution tracker #22](https://github.com/salbatro-p/Auto-piece-nidam/issues/22): latest progress, checks and outstanding work. Dated documents remain historical snapshots.
4. [Architecture](ARCHITECTURE.md) and [contribution guide](../CONTRIBUTING.md): code map, data rules and isolated verification.
5. [Worklog](WORKLOG.md), [acceptance matrix](LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md) and [evidence index](README.md): why changes were made and what actually ran.

## Product boundaries

- Business is the private company application for counter tablets and the owner's phone.
- Shop is a separate future public application. Both use the same authoritative API/PostgreSQL inventory; saved Android data is a read-only copy.
- Arabic, French and English must remain visible at the top; switching must preserve drafts, uploads, sessions and transaction state. Arabic is RTL.
- Company stock, photos and compatibility require factual records and rights. The 447-type merchandise guide and synthetic test datasets are not real opening inventory.

## Choose the right operating path

| Need | Read |
|---|---|
| Resume coding and the current CI failure | [Developer handoff](DEVELOPER_HANDOFF.md) |
| Start a disposable development demo | [Root README](../README.md#start-an-isolated-developer-demo-on-windows), [contribution guide](../CONTRIBUTING.md) |
| Start the existing company's Windows services | [Windows company guide](WINDOWS_COMPANY_GUIDE_AR.md); reuse the activated owner |
| Install the signed Android client | [Android guide](ANDROID_BUSINESS_AR.md), [build 23](https://github.com/salbatro-p/Auto-piece-nidam/releases/tag/business-android-23) |
| Evaluate readiness or a quality claim | [Current status](PROJECT_STATUS.md), [acceptance](LOCAL_PHASE_1_ACCEPTANCE_2026-12-03.md), [live tracker](https://github.com/salbatro-p/Auto-piece-nidam/issues/22) |

The repository is enough to reproduce code/test environments. Actual private databases, configuration, uploaded media and recovery/signing keys remain outside Git and require an authorized secure handoff from the company. Do not request or paste them in public issues.
