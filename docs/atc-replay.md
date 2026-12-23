# Airheart offline research replay

Airheart now has two separate paths. The existing Atlanta replay remains a retrospective counterfactual. The causal runner works from timestamped evidence and produces short simulator trials. Neither supports aircraft control or establishes procedural compliance.

## Reproduce the runs

Use Node 22 or later in the checkout. The original full test suite needs the existing ignored files under `public/data` named `nasr.json`, `map.json`, `models.json`, `replay.json` and `winds.json`. The map is also required for the static build. Restore those exact artifacts from the original checkout when using a clean clone. The November 26 NASR fixture belongs to the national test harness. It supplies no clearance or navigation authority for November 13.

```sh
node --test tests/*.test.js
node --test tests/controller.test.js tests/resolution.test.js tests/orders.test.js
node --test tests/handoff.test.js tests/register.test.js
npm test
npm run causal
node scripts/causal.js --at 45600
npm run build
python3 -m http.server 48631 --bind 127.0.0.1 --directory dist
```

With that static server running, open [the ATC view](http://127.0.0.1:48631/#atc) and choose **Transfer exercise**. The exercise slider uses the shared UTC clock. EX1 has a separate fictional control record. The real flight stays on its existing trajectory. Use **Analytics → Sampled dashboard** for phase-specific counts and **Paired benchmark** for continuous airborne episodes. The API server remains available with `npm start`.

The optional UI test uses Playwright and Chrome. This run used the existing installation with `NODE_PATH=~/.npm/_npx/9833c18b2d85bc59/node_modules SCREENSHOTS=.. node scripts/smoke.cjs` in the disposable copy. The test blocks non-loopback and API requests. For JavaScript syntax checks the changed JS and CJS paths were piped through `xargs -n1 node --check`.

The build collects the static module graph and listed data only. A known derived saved review can be included when the fixed digest and schedule binding match. Otherwise the plan stays deterministic. The static selector excludes paid providers. A prior dist is preserved under a hidden .replay- directory. No raw manuals, private request archives, arbitrary scenario input, authentication files or supervisor reports enter the build. The optional saved review comes from the local verified.json.gz file described in ZTL.md. No new inference or deployment was performed.

## Results on the matching checkout

The starting branch was ui-redesign, clean at `c62b62976e7bd193fa42259214949f3125dad62c`. Node v24.19.0, npm 11.17.0, Python 3.9.6 and PyMuPDF 1.26.5 were used. The baseline came from a Git archive with the checkout's local public/data copied into it. All 107 original tests passed. The earlier missing-file failure did not reproduce. The baseline lacked an npm build script. The expanded suite passed 139 tests with no failures or skips. The production build with the compatible saved review emitted 116 assets plus its hash manifest. Chrome passed at 1280×800, 1440×900 and 1920×1080, including playback, selection, navigation across all six views, dense and empty filters, repeated seeks and console/network checks.

| 2026-11-13 UTC cohort | Flights | Pairs | Proposals / applied aircraft | Verified resolutions / new conflicts | Unknown pairs | Transfers committed | Ownership gaps | Runtime ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Synthetic arrival | 1 | 0 | 0 / 0 | 0 / 0 | 0 | 3 | 0 | 3 |
| Synthetic departure | 1 | 0 | 0 / 0 | 0 / 0 | 0 | 3 | 0 | 1 |
| Synthetic crossing | 2 | 1 | 1 / 1 | 1 / 0 | 0 | 0 | 0 | 2 |
| Recorded segment reports in 30 s through 12:40:00 | 290 | 41,905 | 0 / 0 | 0 / 0 | 41,905 | 0 | 290 | 1,347 |

All four runs ended with zero model calls, pending or stale transfers, and outstanding notifications in the simulator. The archive has no delivery evidence. An empty notification queue provides no evidence of historical delivery. Surface outcomes are unassessed in causal mode. Runtime is one local observation. Pair counts in the causal runner use unordered segment pairs, without inferring a common aircraft from address alone. Only the synthetic crossing supplied a full independent 120-second reference branch. Its result concerns simplified exercise geometry only.

| Full-day sampled dashboard | Recorded events | Plan events | Recorded aircraft-hours | Plan aircraft-hours | Recorded / 100 h | Plan / 100 h |
|---|---:|---:|---:|---:|---:|---:|
| Air | 644 | 124 | 3,305.56 | 3,295.21 | 19.48 | 3.76 |
| Surface | 35 | 31 | 146.90 | 270.41 | 23.83 | 11.46 |

These are the historical ADS-B and saved combined plan branches. Nine previously saved changes were applied, 66 archived, 4,537 previously rejected and 1,533 skipped. Neither a causal benefit nor an operational safety comparison follows from these counts. For the original dashboard, air sampling uses 10 s, a 10,000 ft floor and strict 5 NM and 1,000 ft thresholds, with 2,000 ft above FL410. Surface sampling uses 2 s, 0.025 NM and at least one speed of 4 kt or more. The old generator uses a separate 15 s scan. The continuous paired screen uses each side's airborne exposure with fixed background and separately selectable floors. Its terminal proxy uses 3 NM with a shared approach and linked-airport proximity through 16,000 ft. Wide removes that assumption. Non-RVSM sensitivity uses 2,000 ft when both are at or above FL290. Benchmark assumptions do not establish equipment availability.

## Decision and control boundaries

* The historical generator retains the retrospective 75 s lead. The historical solver, planner, context and guide use complete tracks, future reservations, inferred endpoints, later operations and full-segment estimates. They reject a causal world. Saved historical cases retain their own ID space. New entries with encounter metadata pass through the trajectory screen again on restore. Older entries without that metadata retain only the historical compatibility checks.
* The causal command accepts a local JSON file containing config, events, time and optional reference tracks keyed by flight. See public/ztl/exercise.js for event examples. A report's time is its availability in UTC seconds. Supply later observations as later events. The recorded adapter reads the last two available reports per segment in the selected 30-second window and omits inferred endpoints, route labels, segment statistics and instructions. Segment membership is inherited from the archive. This is a bounded snapshot, not a continuous reconstruction of controller decisions from raw messages.
* Frozen inputs separate observations, assignments, readback, reported flight data and inference. Forecasts project current motion and observed vertical rate. No model can submit coordinates, grants or control events to the causal runner. An optional mock can select a screened index. Proposal and commit recheck version, ownership, pending duties, configuration evidence, other traffic and restrictions. A joint change records one branch event. A changed clock or traffic state invalidates the trial. Active simulation decisions do not replace observed data. Long-horizon closed-loop trajectory integration, lateral maneuvering, speed, hold, terminal, surface and published procedure execution remain outside this branch.
* Geography is advisory. The old overhead example at 33.64, −84.43, field elevation 1,000 ft, aircraft 1,600 ft returned Tower in the generator and A80 in traffic.js. Both now use the same Tower-first lookup. The distinct Tower branch in screen.js still checks operation type, runway row, timing, range and phase for legacy release, stop, runway, pace and go-around effects. Configured polygons use explicit lower-inclusive and upper-exclusive altitude bounds with dated combinations and adjacency. Quadrants are synthetic. No local airspace was reconstructed.
* Only a transfer commit changes the ledger owner. Initiation, track evaluation, coordination, acceptance, radio, point-out approval and relief are separate. A changed package invalidates acceptance. An explicit delivery record satisfies a simulator safeguard and is not an assertion of an FAA acknowledgement requirement. Failed contact requires recovery, amendment and fresh evidence. Timeout and cancellation are explicit events. Selecting a different role on a map never creates acceptance. The fixture's roles, operators, entry events and agreements are fictional. Relief captures preview, briefing, assumption, release and review with open items. Facility-specific checklists still require local evidence.
* The simulator uses a conservative review path for emergency, malfunction, TCAS, TAWS, unresolved alert, failed identification, unknown traffic or coordination. Minimum fuel is a crew report, distinct from estimates and emergencies. Delay reports flag review. The state machine does not predict endurance. Weather reports, holds, aid validity, pressure, speed, release windows and special activity inputs are limited checks on supplied records. They do not model entire services. Scope declarations in config.requires block unsupported scenarios. Unspecified applicability must be reviewed before using a new fixture. There is no external notification path.

## Source reconciliation

The [order record](https://www.faa.gov/regulations_policies/orders_notices/index.cfm/go/document.current/documentNumber/7110.65) and [BB HTML](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/index.html) were checked against [BB Change 3](https://www.faa.gov/documentLibrary/media/Order/7110.65BB_Bsc_w_Chg_1_2_and_3_dtd_7-9-26_Final.pdf), [original CC](https://www.faa.gov/documentLibrary/media/Order/7110.65CC_Basic_dtd_12-24-26.pdf) and [corrected CC](https://www.faa.gov/documentLibrary/media/Order/7110.65CC_Basic_dtd_12-24-26_Corrected.pdf). November 13 stays on BB. The CC research window begins December 24, 2026 and stops at the June 10, 2027 review boundary. The [BB notice register](https://www.faa.gov/air_traffic/publications/at_notices/index.cfm?documentID=1043461) lists 801–807 for this November date. At the CC boundary the profile carries 807 and [808](https://www.faa.gov/documentLibrary/media/Notice/2026-09-17_Notice_7110.808_7-2-1_Helicopter_Separation_Procedures_FINAL.pdf). These are review flags for helicopter, traffic advisory, separation, visual, runway, MEARTS and surface dependencies. Individual notice provisions have not been fully adjudicated.

The dated main-body extraction covers 94 sections and both appendices per edition, with 688 BB and 691 CC numbered headings. The additional numbers are 4-7-14, 7-6-13 and 7-6-14. Renumbering can change the subject of an existing identifier. First heading lines differ at 36 shared identifiers. The lexical reference sets differ on 26 records. These are review leads and include extraction differences. The original and corrected CC editions differ in normalized page text on pages 3, 20 and 567–571, including the 2-1-21 change-summary label and 7-6 scope labeling. Mixed-heading candidates were checked for table and paragraph references. Text extraction cannot validate diagrams or table cell relationships.

For the index rebuild, place the three pinned PDFs as atc.pdf, cc-original.pdf and cc.pdf beside the matching training.pdf. Run `python3 -B scripts/index-faa.py /path/to/sources --orders-only` with PyMuPDF installed. This run used `PYTHONPATH=../pdf-lib python3 -B scripts/index-faa.py .. --orders-only`. The original faa.json.gz remains for archived sources and training. New searches use versioned IDs from orders.json.gz. Training is a separate contextual source. The old Blue Lightning heading now resolves to paragraph 2-1-31 on page 71 in BB.

[The register](atc-register.md) and [JSON evidence](atc-requirements.json) cover all 137 engineering rows. The 69 limited rows have related research checks. The remaining 68 are explicitly gated, including five P1 areas requiring unsupported evidence. These concern radar arrivals, procedural service, visual separation, Class B and surface-area entry. The register indexes clause and note locations, exceptions and references against the [extraction comparison](order-diff.json). It does not establish that every subparagraph, exception, local directive, actor or notice was implemented or independently validated. Specific positive cases remain open wherever only a related check or rejection was tested.

## Artifact record

Source digests are in order-diff.json. The static manifest lists every included asset and digest. SHA-256 values for this run follow.

```text
8c4a88cefbda2edbf0c4fd26c8f0f42091034053b2d1583b242f90303689e99d  scripts/simulate.js before
ec138ecd50bcf0c25dd4cbafc3cfd62a5dbf7d89e726f340381cd64d75ecd930  manuals/faa.json.gz
c7161a8cd83041c7d7f902ba60ebd24b8745f5b84c8a2bb970b2c6ddf9ddd616  manuals/orders.json.gz
4a3c5ff6bcc55356d1ac49890c64d801fba1c37d504933fda7d4b049acb653bb  public/data/nasr.json
fd62fe197ce0e5c2f7133b602d536284e5308adf3cb5978084d5cf92fb6c2c12  public/data/map.json
cc4810368b81748466325a809da65baf77fdb51f82cd086bef837778cd8fac5a  public/ztl/fleet.json
4f7542c2e21b65bdd452160d211435417905c90f45f61aef2cf05fec81f39ac5  public/ztl/schedule.json
764ea84fe38343237f9a64d909174870b06a7b2a00a161c53320f90dd21639c0  dist/manifest.json
```
