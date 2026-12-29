# Atlanta Center separation study

Use the November 13, 2026 UTC replay for offline research only. Simulated proximity counts cannot establish actual violations or operational safety. The Center study, new Simulation reviews and the Analytics paired benchmark default to **Standardized**. The archived planner tables, optional historical playback, legacy audits and independent sector assessment retain their original definitions.

## Modes

- **Standardized** applies a simulated 5 NM horizontal threshold, with 1,000 ft vertically through FL410 and 2,000 ft above it. Both limits must be breached at the same instant. Unknown RVSM is treated as eligible only in the calculation. The aircraft evidence remains unknown. An active negative or degraded record requires 2,000 ft when both aircraft are at or above FL290. This also holds if a positive record overlaps it. The same rules apply to detection, the deterministic optimizer, menu predictions and the continuous maneuver guard. No extra 10 NM buffer is imposed solely because wake applicability is unknown.
- **Context-aware** keeps the conservative unknown-status behavior documented below. This profile remains available with the CLI key `context`.
- Both modes retain supported verified wake constraints and qualified sector directives. Neither assumes a three-mile area from proximity to an airport. Fixed and scheduled aircraft remain locked. RAG excerpts cannot grant eligibility or authorize a maneuver.

## Inspecting results

The default replay uses the standardized full-day solver and accepted Luna trajectories. **Simulation → En-route separation** switches both the scoring rules and the active study paths. **Load full-day benchmark** restores that replay after an archive, prediction or small-batch experiment. **Analytics → Fleet metrics** links to the same rows as **Conflicts → Center benchmark**. The separate paired benchmark compares recorded traffic with the current playback, so its recorded column has a different baseline.

Select **ZTL ARTCC** or **Above 10,000 ft** and an outcome. Click a UTC time to open both aircraft at that episode’s closest approach. The map keeps the verified final traffic moving, with optional dashed initial or solver paths for the pair. The inspector compares spacing at that instant. The episode column indicates a matched interval, which can have a different closest time. A missing point means the segment was outside its track window. The interface displays verified actions, related decisions and retrieved passage IDs when available. The provider returned a menu choice, without a narrative rationale.

The verifier matches each prior episode at most once by unordered segment pair and overlapping UTC interval. A displaced episode counts as one resolution and one new episode. An overlapping episode can worsen in severity, closest distance, duration or time extent. New and worsened rows can also appear under existing or later resolved outcomes. Solver resolutions include the original fleet and airport planning stages.

| Standardized | Original | Solver resolutions | New | Worsened | Luna resolutions | Remaining |
|---|---:|---:|---:|---:|---:|---:|
| Above 10,000 ft | 2,384 | 2,343 | 99 | 5 | 23 | 117 |
| ZTL ARTCC | 2,308 | 2,054 | 48 | 9 | 20 | 282 |

Subtract new episodes from the two resolution counts to get the headline net reduction. The two populations overlap.

## Run and audit

The following commands are offline. Preparation requires the October 29 NASR graph and the original regional wind frames described in ZTL.md. It checks the independent-route reconstruction against both archived summaries before starting the en-route solves. The other commands use the resulting private checkpoints. Audit requires an already completed paid run.

    node --max-old-space-size=7900 scripts/prepare-center.js graph.json.gz visits.json
    node --max-old-space-size=7200 scripts/center-study.js --plan
    node --max-old-space-size=7200 scripts/center-study.js --mock
    node --max-old-space-size=7200 scripts/center-study.js --audit
    node --max-old-space-size=7200 scripts/center-study.js context --audit

Only use the following two billable commands with explicit provider consent. They use the configured Luna model with no dollar cap and at most three pending batches. Completed groups are reused. A denial stops further dispatch. Repeating the same command after a quota refill reuses completions. Uncertain delivery blocks automatic repetition. Authorization headers, source records and aircraft identifiers are excluded from the prompt.

    node --max-old-space-size=7200 scripts/center-study.js --execute
    node --max-old-space-size=7200 scripts/center-study.js context --execute

Omitting the profile selects `standardized`. To rebuild the pinned November 13 replay from its original inputs and completed local checkpoints, run these offline commands.

    node --max-old-space-size=7200 scripts/center-replay.js graph.json.gz visits.json
    node --max-old-space-size=7200 scripts/center-study.js --audit --pack
    node --max-old-space-size=7200 scripts/center-study.js context --audit --pack
    node scripts/center-summary.js
    node --max-old-space-size=7200 scripts/audit-center-replay.js

The shared file stores initial path differences and scoped events. Each mode stores verified revisions, measured episodes and a limited decision summary. Requests and private evidence stay outside the public files. The summary pins file hashes to the schedule. The final command independently scans all three stages and checks each pair, interval and closest separation against the packed results.

The default local study is in `data/center-20261113-v4/`. The v3 original-versus-context reports are separate. To replay those, use `center-study.js original --audit` and `center-study.js context --audit --v3`. Use `prepare-center.js graph.json.gz visits.json --v3` to rebuild historical inputs.

To supply verified evidence, use a new `ZTL_STUDY` environment name for every command and pass the evidence JSON as the third argument to prepare-center.js. Keep evidence private. An existing study rejects changed preparations and request bindings.

## Comparison

The two configurations share the scheduled airport plan and the fixed background. Each reruns the existing five-pass optimizer for unlocked participants in the union of that configuration's two target populations. They use the same maneuver generation code. Both configurations use the shared resolver for all airborne pairs in the study, including when checking effects on intervening traffic. The original saved schedule itself is held fixed as the starting point for both en-route optimizations.

For each configuration, Luna receives only bounded options with anonymous simulation samples. Only cases overlapping a modeled ZTL encounter receive the date-matched ARTCC excerpts. Sparse option IDs are verified against the menu. Decisions apply sequentially against current reservations. The continuous planning check includes every overlapping flight. It rejects a remaining target or any new, extended, split or worsened encounter. Final scans check all altitudes, the inclusive altitude floor, the strict floor and the continuous Center windows. Audit rebuilds the requests, reuses recorded numeric choices and compares the full report digest.

The high-altitude population requires both aircraft strictly above 10,000 ft, with the existing 90-second merge rule. The ZTL population uses simultaneous modeled Center windows and continuous episodes. These populations overlap. Clearance measures net reduction from the initial independent routes. The report's increment measures net reduction from the reoptimized schedule. Cross-score compares the same final paths under the other configuration, which separates the effect of the scoring definition from the effect of the chosen trajectories.

## Evidence contract

The optional file uses date `2026-11-13` and arrays `aircraft`, `pairs` and `directives`. Every row requires verified true, a nonempty source and a half-open start/end interval in UTC seconds within the replay day. Verification is the data curator's responsibility. The loader checks structure and identity. It cannot authenticate a source. Missing fields stay unknown. Do not supply inferred priors or retrieval output as verified data.

- Aircraft records bind a numeric id and key from coverage.segmentKey to rules (IFR or VFR) and rvsm (approved, negative or degraded). Context-aware approval credit requires a unique current record for each aircraft, both IFR and both approved.
- Pairs bind two ids and corresponding keys in the same order. Evidence used for spacing credit must have scope `simulation-envelope`, covering all candidate paths during that interval, coordinated and altitudesVerified true. Never reuse an observed authorization for changed geometry. Wake kind none explicitly excludes applicability. Kind enroute uses the leader segment ID, speed in knots and the published type weight classes. The modeled distance overlay applies within the vertical screen. It does not model wake transport or time-based procedures.
- A sector directive requires a charted sector such as ZTL 16, floor and exclusive top in feet within the chart, its lat/lon ring, and displayable true. The matching pair must have the same sector, mode eram, identified, reliable and symbols3 true, trk false and either trackBased true or a verified maximum range in maxRangeNm (mssr true when applicable). The radar helper checks the range and FL230 ceiling. Both targets must occupy that same charted sector and authorized area. Synthetic sectors give no reduced spacing credit. Slices split at evidence, altitude and directive boundaries.
- The context-aware fallback assumes 5 NM below FL600 and 10 NM at or above it. Unknown RVSM eligibility uses 2,000 ft when both aircraft are at or above FL290. Above FL410 the vertical screen is at least 2,000 ft and above FL600 it is 5,000 ft. Otherwise the default is 1,000 ft. The planning buffer remains 10 NM unless applicability of wake constraints is explicitly excluded. These are conservative simulation choices. Missing eligibility does not establish an aircraft's status.
- The [FAA aircraft designator table](https://www.faa.gov/documentLibrary/media/Order/FAA_Order_JO_7360.1K_Aircraft_Type_Designators.pdf) provides type-level CWT, FAA weight class and source page. Regenerate with PyMuPDF via `python3 scripts/index-wake.py path/to/order.pdf`. The extractor checks the PDF digest and omits ambiguous matches. A type code alone does not establish a wake relationship, RVSM authorization or flight rules.

The existing research rules are based on [FAA vertical separation](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_5.html) and [radar separation](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_5.html). The repository's dated ARTCC corpus controls retrieval. The study does not assert availability of actual flight plans, facility directives, sector configurations or sensor surveillance for this day.
