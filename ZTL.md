# Atlanta Replay

Run `node server.js` from this folder using Node 22 or later. Open [Airheart](http://127.0.0.1:8787) or use the port printed by the server. All six views share a single simulation. Legacy mode URLs and `november.html` retain valid section anchors. Choose **ADS-B** or **Split** within Airspace for the record. This is offline research only.

**Simulation** lists runway, taxi and hold events by airport. The inspector jumps to each event. **ATC Instructions** includes a decision outcome filter and search by either participant. Only accepted changes reverified against the current plan receive markers. Marker times are original closest approaches. Opening an archived result preserves the clock. **Analytics** includes a breakdown of unchanged airport plans. A local-to-local flight is counted at each endpoint and only once in the overall count.

The map, roster, instructions and conflict list keep ZTL ARTCC operations in scope. Each flight’s enter and exit times follow the replay altitude thresholds: terminal assignment is considered at or below 16,000 ft, and above 16,000 ft the modeled owner is ZTL ARTCC. Chart sector floors remain 0, 11,000, 13,000, 24,000, 30,000 and 35,000 ft. A selected flight draws ARTCC phases as a solid track and the remaining simulated phases as a dotted track. The inspector lists ARTCC enter and exit times, plan status, and current telemetry. Unselected traffic and the roster stay within the ARTCC windows. **Conflicts → Center benchmark** also supports the strictly above 10,000 ft population. When inspecting a pair, solid lines show the full final paths and dashed lines show the selected earlier stage.

Startup verifies the pinned fleet, airport schedule and [Center benchmark](docs/center-study.md) files. The standardized solver and Luna revisions apply automatically. **Simulation → En-route separation** loads the matching full-day plan without a provider call. **Restore airport schedule** removes the study revisions. **Load archived Luna run** still uses the historical schedule-review check. The benchmark list is available only while its paths are active. Airport reservations and recorded background stay fixed during the Center pass.

## Current Phase 3 model

The planner retries unresolved segments against the updated full-day reservations, with KATL first in that pass. It explores additional approaches, speed changes, departure times, holds and mapped parking alternatives. A candidate must meet the same time, aircraft and airborne count screens described below. A retained Phase 2 route has no inferred touchdown or taxi. Fallback labels describe a blocking screen, not a unique cause or a proof that no other schedule exists.

The scheduler checks moving points (including the connection to the runway) against modeled and available fixed ground tracks at each linked field. A continuous 0.015 NM center-distance screen tests simultaneous positions on linear legs, including opposing traffic and junctions. Directly intersecting runway axes share occupied intervals with an eight-second buffer. A blocked candidate can use a different mapped taxi path or a later movement after fresh airborne checks. No gate assignment, complete surface map, aircraft footprints, pushback, or all-day parking inventory is available. A ground track without a connected taxi route gets a runway roll only. Fixed observations can be missing and conflicts between two immutable tracks are not resolved.

The October 29 [STARDP](https://nfdc.faa.gov/webContent/28DaySub/2026-10-29/STARDP.zip) archive supplies lateral fixes. [FAA CIFP cycle 2611](https://aeronav.faa.gov/Upload_313-d/cifp/CIFP_261029.zip) supplies matching runway branches, common routes and supported restrictions. Only matching airport, direction, runway and ordered fix sequences are labeled. En-route transitions are not inferred. Unmatched candidates use modeled vectors. Modeled connections include runway extensions, headings, fly-by arcs and vectors. A supported initial climb minimum is checked at the modeled climb point. The altitude fit screens exact, minimum, maximum and supported window constraints within climb/descent bounds. A speed ceiling uses wind-adjusted true airspeed as a conservative proxy, without instrument airspeed calibration. Restrictions use nearby modeled samples within 1.5 NM, not exact crossing times. Unsupported path types are skipped. This does not implement full chart restrictions, aircraft equipment eligibility, terrain, missed approaches, actual clearances, runway configuration history, or regulatory validation.

### Rebuild and verify

Use the original November 13 weather and OpenAP files and both matching archives. The builder writes a separate overlay. Rebuild the offline review proof after any trajectory change, then run the comparison again without the pack flag. Supplying sources adds branch and wind checks. The optional CSV directory must exist.

```sh
node --max-old-space-size=7200 scripts/terminal.js STARDP.zip visits.json performance.json.gz CIFP.zip
node --max-old-space-size=6600 scripts/audit-terminal.js --sources STARDP.zip CIFP.zip visits.json --csv /path/to/output
node --max-old-space-size=6600 scripts/combined-review.js --pack
node --max-old-space-size=6600 scripts/combined-review.js
npm test
```

Use `--standalone` on either audit to verify the preserved `terminal.json` and its original compatibility check. The following historical notes describe the earlier builds and archived interfaces.

## Standalone Phase 3 reference

### Coverage and limits

The 13 November build attempts terminal changes on 4,733 eligible planned segments. It schedules 2,932, with 3,300 movements across 114 airports. Both endpoints can be local. The remaining 1,801 retain their Phase 2 paths and display a fallback reason. Overflights, excluded traffic and all 5,603 fixed segments stay in the population. A fallback aircraft can still appear at an airport reference point. Only scheduled movements appear in the Terminal airport navigation and board.

- Published lateral fix sequences come from the [FAA STARDP archive for October 29](https://nfdc.faa.gov/webContent/28DaySub/2026-10-29/STARDP.zip). The planner uses airport-associated branches, filters direction and detour geometry, and constructs fly-by arcs, runway extensions and direct links. 803 departures and 323 arrivals use procedure fixes. Other scheduled operations use modeled vectors. Runway applicability, equipment authorization, altitude and speed restrictions on individual fixes, missed approaches, terrain and chart legality are outside the model.
- Runway length screening uses group assumptions. Archived forecast wind determines the preferred end of each strip at the original event time. The scheduler considers alternatives in traffic order and tests revised timing, temporary speed reductions and modeled level racetracks. Wind, wake grouping and every slot interval are research approximations. The model does not reproduce live weather, actual runway configurations or ATC clearances.
- A slot reserves a physical runway across both directions. Additional spacing depends on movement and modeled leader and follower categories. The scheduler checks mapped crossings, short parking reservations and nearby observed fixed-traffic occupancy. Taxi routes use the bundled centerline network with short modeled runway connectors and estimated parking locations on aprons or at line ends. Stand numbers are local node identifiers. 3,020 movements have taxi routes. The rest end or begin with a runway roll. There is no gate inventory, taxiway collision resolver, intersecting-runway dependency model or complete airport surface surveillance.
- Supported profiles use the local OpenAP aircraft mass, thrust, wing area and cruise data. Other types use group profiles. Estimated fuel covers 4,440 planned segments using 80% maximum starting mass, forecast wind, bounded flow interpolation, idle taxi and modeled takeoff flow. The flight report gives the time spent at model bounds. No fuel is inferred for unsupported types or fixed traffic.
- A candidate must fit within the day and same-aircraft windows. The full-fleet reservation index checks total, close-or-closer and under-500-ft episode counts for the affected flight at both altitude scopes. Equal counts may involve different pairs or durations. The packed result is rechecked by continuous full-day scans. Ground time and display estimates do not enter airborne metrics. Counts are research proxies and cannot demonstrate real-world safety or fuel savings.

| Airborne episodes | Recorded | Fleet Plan | Terminal |
|---|---:|---:|---:|
| All altitudes | 9,028 | 8,578 | 7,010 |
| Under 500 ft slant distance | 18 | 15 | 13 |
| Both aircraft ≥ 10,000 ft | 655 | 170 | 101 |

## Phase 2 and earlier reference

The following describes earlier interfaces. Their modes are retired. The original data and saved results remain available for comparison and rollback.

- **Airspace** opens on a revised route. Use **Example route** or select a flight to see its profile, route and planning decision. On the right, gray airborne symbols represent fixed recorded traffic. Gold marks selection. Recorded and planned arrival times can differ. The plan ends at a modeled airport point or the regional exit. Airport movement navigation still uses recorded events.
- **Traffic** and map filters retain Phase 1's endpoint and continuity checks on the source record. A plan is eligible independently of the display filters. The inspector identifies recorded background and gives its reason. Use **Show all → Apply** to inspect all segments.
- **Conflicts** shows all-altitude airborne episodes. Filter by aircraft, altitude at closest approach, or whether a pair includes a planned aircraft. Opening a pair temporarily reveals both participants. Classifying a whole episode by its closest point differs from clipping tracks to 10,000 ft before scanning.
- **ATC Instructions → Deterministic plans** lists offline plans at flight start. Choose **Load saved Luna run** to open the full local review without a model call, or open `/?review=luna#atc`. **Luna decisions** defaults to applied changes. Filter by either callsign or hex code and by outcome. The first callsign on an applied row identifies the changed aircraft. Green diamonds mark all applied decisions across the day, independent of list filters. Open a row, diamond or previous/next control to inspect the pair in Airspace. Times refer to the original closest approach. A release shift can put the revised aircraft outside its flight window at that time.
- **Simulation** shows the independent baseline and final counts. **Analytics → Benchmark** compares full airborne tracks, reports exposure, allows alternate thresholds, and exports episodes. The default terminal scans and 10,000 ft sensitivity are precomputed. Other variants run locally on request.

### Independent routes and fleet scheduling

1. **Demand.** Use the Phase 1 archive evidence on recorded positions. A local airport contributes its reference point and elevation. A boundary crossing contributes the first or last in-region coordinate. Departure requests use the first airborne UTC, and overflights and arrivals also use entry altitude and available speed. The exit coordinate is a regional demand constraint. The planner does not recover filed intent. It does not copy intermediate fixes, bends, altitude profiles, speed profiles or observed arrival times. When available, distance from the exit to the inferred onward airport influences target altitude. The next segment of the same aircraft limits the available time.
2. **Routing.** Search a forward-only corridor graph through the local subset of the Oct 29, 2026 FAA NASR graph. Favor published adjacency and penalize distance, turns and lateral deviation. Test central and offset corridors. Display a named airway only when the final altitudes along the link satisfy its numeric envelope. DCT denotes a modeled direct link. Short legs can be direct. Airway links are modeled bidirectionally. Procedure selection, equipment eligibility, direction restrictions, terrain, wake and operational legality are outside this research model.
3. **Trajectory.** Generate smooth turns, integrate the archived GFS wind field and apply nominal aircraft-group speeds, ceilings and climb/descent bounds. Constrain modeled groundspeed changes to 1.5 kt/s with rounding tolerance and screen track changes with a 35° bank proxy. Airport endpoints approximate liftoff and touchdown. There is no taxi, runway sequencing, fuel calculation or aircraft-specific dispatch feasibility in this mode.
4. **Optimization.** Reserve all tracks, including future departures, first. Screen continuous piecewise-linear overlaps using the same terminal proxy as Analytics at all airborne altitudes. Use a time and latitude index for candidate checks. Revisit participants in severity order, alternating pair priority. Try altitude targets, speed scales, other corridors and local departure delays up to five minutes. In the first four passes, reject proposals that increase the count of highest-tier, close-or-higher or total episodes involving that aircraft. Prefer reductions in that order, then less time inside thresholds. The fourth pass focuses on close encounters. A final pass tests departure slots in five-second increments and speed changes in one-percent steps. It may add up to two ordinary episodes per under-500-ft episode removed, provided the combined close-or-higher count does not rise. This is a research weighting. Recheck the full fleet after each pass. This is bounded local search and can leave unresolved conflicts.
5. **Coverage.** Keep same-airport, military, incomplete, stationary, very short and infeasible segments as fixed background. Their airborne legs contribute to both reservation checks and final metrics. Ground-only intervals and pairs sharing an aircraft address are excluded. The simulation cannot account for aircraft missing from the source data. Background-to-background episodes are counted but cannot be changed. Absolute counts and rates can differ because of unequal airborne duration. Compare initial and optimized plans to measure optimizer effects. This comparison cannot establish real-world safety or savings.

### Fleet rebuild and verification

The bundled compressed `public/ztl/fleet.json` works offline. With Node 22 or later, run `node scripts/audit-fleet.js` to reopen all saved paths, check timing, geography and motion bounds, and recompute the two full-day benchmark scopes from the shipped data.

To rebuild, supply the Oct 29 `nasr-graph-2` cache from adsb-replay-lab and the regional `visits.json` produced by `scripts/routes.py`. Only the wind frames are used from the latter. Regenerate the Phase 1 coverage data first if the underlying tracks change. The planner writes a draft under ignored local data. The audit verifies it before replacing the packed file. The last command regenerates the initial comparison without optimizing again.

```sh
node scripts/leg-evidence.js /path/to/traces
node --max-old-space-size=6000 scripts/fleet.js /path/to/graph.json.gz /path/to/visits.json
node scripts/audit-fleet.js --pack
node --max-old-space-size=6000 scripts/fleet.js /path/to/graph.json.gz /path/to/visits.json --initial
```

### Display reconstruction in both Atlanta modes

Search results and Traffic use the aircraft ICAO address plus the archive’s estimated leg index. The UTC shown is the first retained segment start. Repeated callsigns can have different airport pairs and times. The all-traffic view contains 11,683 legs and 13,292 original segments. To inspect restricted groups and incomplete coverage, choose **Show all** in the route filter, then **Apply**. Toggle **Show estimated paths and positions** there. This only changes the display.

- The compressed leg evidence file associates outside observations and omitted short pieces with the original airborne block and its adjacent ground windows. Existing in-segment reports keep their original times and segment IDs. The display has 3,188,917 timed regional samples, including 90,091 extra reports. Alternate reports at shared timestamps and reports without altitude in the original marker file remain markers. Aircraft missing from the archive cannot be reconstructed. The original extraction separates airborne blocks across gaps longer than 300 seconds. No guesses are made across different leg IDs.
- Solid traces preserve each side's paths. Dashes and a dashed aircraft ring indicate an estimate. The selected label also shows EST. A connection needs two airborne endpoints, at most 300 s elapsed, plausible implied speed, altitude change, compatible courses and no polygon exit. An outside report splits the trace into distinct visits. Unsupported gaps stay open. Each simulated portion uses its own clock, position and motion. Additional observations are recorded-side evidence only.
- A supported local airport with a low climbing or descending track can anchor a short extension, preferably to a directionally compatible runway threshold. The limits are 4 NM and 150 s. **Approach only** does not establish a landing. Only actual surface reports qualify as **ground observed**. A modeled airport endpoint is an approximation. A nearby entry or exit uses a bracketing outside report or a stable motion projection limited to 4 NM and 60 s. Airborne endpoints with insufficient support remain **incomplete** or **cut off by replay** near midnight. Nothing extends past the UTC day. No taxi or ground movement is extrapolated.
- The altitude graph and segment metrics exclude estimates. Raw landing counts, controller inputs, optimizer traffic, provider context, and both benchmark populations stay separate from all reconstructed spans.

Check N109TJ at 20:58:43 UTC, segments 300 and 301, with a 157 s reporting gap. UAL2210 at 01:32:18 UTC, segments 5350 and 5351, exits and re-enters. DAL2511 at 18:52:04 UTC, segment 2922, stops on approach to KATL.

### Optional Fleet Plan review

**Simulation → Luna review** starts in mock mode. Choose 1–10 cases. Only **Run mock** runs the local test double. Choosing the paid provider and confirming a new batch would send at most one structured request per eligible case through the loopback server and its configured model. No paid request runs on load or during restore. The model receives numeric simulated states, encounter limits, a Fleet Plan case ID and an enumerated menu, plus server-selected procedural context for modeled Center pairs. The provider can abstain or select one option. The default mock always proposes the first option. It does not measure model performance.

Each batch starts from the packed deterministic baseline. Cases are ordered by tier and closest simultaneous distance. Fixed-only episodes remain in the totals and never enter the batch. Options cover bounded local release shifts within the original five-minute allowance, and temporary altitude reductions on eligible direct, level cruise segments. The verifier checks the menu, endpoints, clock, same-aircraft windows, profile bounds and all overlapping aircraft on the current simulation, including fixed traffic. Revisions must eliminate the target without creating, extending or worsening other episodes at either floor. Accepted changes trigger fresh full-day scans before publication. The deterministic instruction log stays available. The inspector flags verified changes.

The latest batch per provider is local to this browser and origin. The saved record holds the case ID, choice, state fingerprint and outcome. **Recheck saved batch** validates it again without contacting the model. **Restore deterministic** or reloading removes reviewed changes from the active simulation. Replay’s original server-side controller files are independent. The review counts exclude skipped cases from reviewed. Net episodes measure the change from the deterministic result. One proposal can affect multiple episodes.

| Full day, terminal proxy | Recorded | Initial | Deterministic |
| --- | ---: | ---: | ---: |
| All airborne episodes | 9,028 | 14,913 | 8,578 |
| Under 500 ft slant distance | 18 | 523 | 15 |
| Both at or above 10,000 ft | 655 | 2,310 | 170 |
| Under 500 ft in that scope | 0 | 81 | 0 |

The 2,433 fixed-only episodes remain included in all three all-altitude totals. Do not compare these totals with the matched-window benchmark in Atlanta · Replay.

### Full-fleet Luna run

The full run is separate from the browser's small manual batches. At the local server, open **Simulation → Load verified full run**, or use `/?review=luna#analytics`. Loading an existing report makes no model call. **Restore deterministic** or opening `/` returns to the unchanged initial comparison. The original Replay controller has a separate queue and separate storage.

The CLI builds the severity-ordered list from the packed deterministic day. Fixed-only pairs stay in both benchmarks. Numeric, anonymous simulation states are rounded for the model. A ground sample in the context window is marked unavailable. Trial options include a 1–9% tapered slowdown as well as existing release and altitude options. Speed changes preserve the path, entry state, terminal speed and altitude at each vertex. Revised times integrate the same segment distances. The simulator checks acceleration, turn rate, vertical rate, the UTC day and other flights by that aircraft. A preflight check supplies pair exposure and a neighbor risk flag for options that clear the pair. The model can choose only a menu index or abstain. A feasible option does not necessarily resolve the encounter.

All proposals refer to one deterministic snapshot. The verifier independently rechecks them in priority order against all current reservations. Cases involving previously modified participants are superseded. A new, extended or worse proximity episode at either altitude scope causes rejection. Two full continuous scans must agree with the incremental result before any review is published. The output keeps deterministic paths and original Replay decisions intact. Counts of verified changes and net episode changes are separate.

Offline checks from the checkout with Node 22 or later

```sh
npm test
node --max-old-space-size=7500 scripts/luna-fleet.js --plan
node --max-old-space-size=7500 scripts/luna-fleet.js --mock
node --max-old-space-size=7500 scripts/luna-fleet.js --audit
```

The audit requires all saved replies. It reconstructs the result and checks the existing verified report. Only `node --max-old-space-size=7500 scripts/luna-fleet.js --execute --cap-usd=10` enables billed calls in this CLI. The command uses standard GPT-6 Luna, at most ten cases per structured response and ten concurrent requests. The first group must succeed before concurrent work starts. Up to 1,536 output tokens are permitted per request. No external tools are enabled.

The private directory `data/fleet-luna-20261113-v1/` contains a dataset and menu fingerprint, a process lock during execution, per-group checkpoints and the compressed verified result. Keep this directory to preserve the budget and prevent resubmission. Completed groups are reused. Ambiguous network interruptions retain the full reservation and block automatic repeats. Explicit rate limits allow bounded backoff. A changed dataset or request format cannot silently restart the same run.

The $10 limit applies to this full-run ledger. It does not control other applications, Replay jobs or separately authorized browser batches. Reservations use UTF-8 request bytes plus 4,096 tokens of framing allowance, and the full output limit. The ledger uses conservative rates of $0.30 per million input and $0.60 per million output, including an allowance for cache writes and service premiums. After a response, reported token usage replaces the reservation. These are spending safeguards, separate from the provider's invoice. Recheck rates before authorizing future work.


### Phase 2 rollback

Stop the local server. From the Airheart checkout, run `git apply --check /path/to/undo-phase2.patch` using the supplied rollback patch. Only if the check succeeds, run `git apply /path/to/undo-phase2.patch`. This returns edited files to their pre-integration contents, including uncommitted Phase 1 work. It leaves controller history and unrelated files alone. Restart the server. If the check fails, inspect any subsequent edits before applying individual changes. Avoid resetting this checkout.


The following replay and controller notes describe **Atlanta · Replay** unless otherwise indicated.

## Present the replay

Choose **Present** to hide setup and filter controls. Press Escape to leave presentation mode. The Simulation tab summarizes the full day. Select **Airborne alerts** or **Surface alerts** for the full-day comparison. The left number is the recorded ADS-B count and the right number is the current simulation after controller changes. **Luna plans applied** counts saved proposals that passed the verifier. One maneuver may affect multiple alerts.

When the saved run includes the coordinated altitude change at 12:30:50 UTC, the replay opens paused on SKW3983. Choose **Featured replay** to return to that example and clear filters. Its simulated gap compares vertical spacing at the same encounter time before and after applying the plan. It does not measure a change in the historical flight. In the instructions feed, the selected aircraft's applied plan remains at the top for five simulated minutes. The arrows beside **Luna interventions** jump between saved maneuvers. The green diamonds mark them on the timeline.

Choose **Luna decisions** to inspect applied and rejected plans. **Analytics → Replay metrics** compares full-day baselines. **Flight metrics** in the inspector compares the selected segment. Playback incorporates verified changes. Fuel estimates and baseline tables are precomputed before those changes.

## Visible traffic

The filter in **Airspace** and **Traffic** controls both maps, map search, airport movements and the roster. **Complete routes** requires evidence at both ends of the regional segment on both tracks. **Show all → Apply** restores all 13,292 segments. The default also hides same-airport returns and military-flagged aircraft. **Default → Apply** restores this selection. The dialog previews the full-day count. A conflict or instruction opened explicitly can temporarily show filtered aircraft until selection changes. Controller inputs, saved plans, conflicts and analytics keep their existing populations.

- Boundary evidence requires an adjacent usable airborne archive report outside ZTL within 100 seconds and within the extractor's jump tolerance. Both endpoints at that crossing must be within 3 NM of the boundary. No crossing time or position is invented.
- Airport endpoints must be within 4 NM of the matched field. Both sides need ground reports or a low-altitude estimate within 1,600 ft of field elevation with at least 125 ft of recorded climb or descent in 100 seconds. Labels describe the in-region portion. Estimates can still be wrong.
- The default excludes stationary tracks, airborne gaps over 100 seconds, jumps above the extractor limit and abrupt high-speed reversals. These are conservative display heuristics. Use the other scopes to examine excluded tracks.
- Aircraft groups prioritize the archive military flag, same-airport matches and known cargo callsign prefixes, then use type codes. They cannot establish ownership, passenger service, training intent or actual flight rules.
- Solid gold shows the flown path and dashes show the remainder. Circles mark segment ends. The aircraft symbol uses a short centered motion estimate in flight. Telemetry retains the recorded or simulated track. Positions fade near segment endpoints without extending coverage. Turn on **points** to inspect the original reports.

Rebuild the supplementary boundary and military evidence after changing regional data with `node scripts/coverage.js /path/to/traces` using the same extracted daily traces as the route builder. Include `public/ztl/coverage.json`, `coverage.js` and `route-filter.js` in static copies.

## Explore

- Play or scrub through 13 November 2026 UTC. The maps share time, zoom, and pan. Click a plane, search by callsign or hexadecimal address, or choose a message. Airborne icons use the panel color and surface icons are lavender. The selected aircraft turns gold. The full colored line shows its segment. Gold squares identify inferred fixes on the right. Zoom to reveal their labels. Open **Inferred route** to review the path.
- Choose KATL or another airport and press **Next movement**. The list ranks airports by recorded transitions. Zero means no usable surface transition for that field. Choose a speed beside Play. Wheel to zoom and drag to pan.
- Filter the simulated instructions by controller type, facility and callsign or address. Use **Full day** for later messages and **Show earlier instructions** to page back. Times are UTC. Click an instruction to seek. Select **Fit ZTL** to reset the viewport.
- Analytics shows full-day metrics. The flight inspector shows paired telemetry and estimated segment fuel. Flight metrics compares the selected segment. Track is ground direction, not airframe heading. If the simulation and recording finish at different times, the earlier one disappears. No aircraft is held at its last point.

## Historical reconstruction and benchmarking

**Recorded ADS-B** now uses all 3,098,826 usable timed positions within the 13,292 retained segments, including 1,839,662 restored positions. Select an aircraft and use the **points** button to toggle the observation layer. Blue-white dots identify timed observations. Hover to see their UTC times and locations. Amber squares are alternative positions with an already used timestamp (3,020) or reports without altitude (7). They remain visible for inspection without creating impossible instantaneous movement or inventing an altitude. Overlapping positions can look like one dot. The line connects observations. Movement between them is interpolated. Original reporting gaps, excluded segments and unavailable reception remain unknown.

| Retained intervals in seconds | Median | Mean | 95th percentile | Longest |
| --- | ---: | ---: | ---: | ---: |
| Airborne, restored | 3.82 | 6.892 | 19.84 | 99.98 |
| Ground, restored | 2.01 | 4.031 | 15.54 | 44.98 |
| Airborne, previous | 17.75 | 17.383 | 22.68 | 110.38 |
| Ground, previous | 4.79 | 7.272 | 21.27 | 46.95 |

Intervals are computed over consecutive same-phase observations within retained visits. They describe archive coverage, not transmission frequency. The previous sample series remains available for sensitivity checks and keeps controller plans and fuel estimates reproducible. To rebuild the supplementary files after generating paths, run `node scripts/density.js /path/to/traces` with the directory of extracted per-address archive files. Keep reports0–26, cadence.json, paths0–26, region.json and hybrid.json together.

### Analytics → Benchmark

Only segments with identical entry UTC, location, altitude, speed and track in both arms qualify. We exclude stationary tracks and use the intersection of coverage, capped at the simulated end after the local solver. A later delay cannot lengthen historical observation time. The metric includes separate airborne exposure per arm, since takeoff, landing and altitude changes can move an aircraft into or out of eligibility. Both arms require two airborne endpoints for each evaluated leg. The recorded arm reflects all prior operational decisions, weather and pilot behavior. Controller intent, prevented encounters and actual legal separation status cannot be inferred from tracks alone.

The benchmark computes simultaneous horizontal and vertical proximity continuously over piecewise linear segments in a local tangent plane. The ten-second bins are a spatial search optimization. They do not discard observations. This differs from the header's periodic controller screen. Episode gaps up to 90 s merge by segment pair. In the CSV, the closest 3D approach, independent horizontal and vertical minima and their UTC timestamps appear separately. The larger source interval at 3D closest approach indicates how much interpolation may be involved. Results can be sensitive to barometric errors, close parallel approaches, formation, gaps, ground flags and inferred routes.

The model uses [FAA radar minima](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_5.html) and [vertical minima](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_5.html) as scenario references. Below FL600 assume 5 NM, with 10 NM at and above FL600. The terminal scenario assumes 3 NM for a shared approach assignment within 40 NM of linked fields at or below 16,000 ft. This proximity test is a proxy. Actual radar mode and authorization are unavailable. Use the wider scenario to remove the assumption. The vertical model uses 1,000 ft through FL410 and 2,000 ft above. The non-RVSM scenario assumes 2,000 ft when both are at or above FL290. These are simplified research scenarios. Visual separation, wake categories and other procedural exceptions are unknown.

Severity uses mutually exclusive research tiers. Proximity means simultaneous penetration of both modeled limits. Close means below 1 NM and 500 ft simultaneously. The highest tier flags a 3D range below 500 ft. The [FAA near-midair reporting definition](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap7_section_7.html) includes collision hazard and crew reporting. A geometry flag alone cannot confirm such an incident.

### Analytics → Human vs Luna

This separate local exercise includes saved airborne cases where Luna proposed single or coordinated profile changes. Rebuild the world after the local solver and replay only earlier accepted decisions. The participant and the saved model proposal start from that identical world. Both use the same trajectory builder and independent checker. Rejected changes leave the path untouched. Target-pair performance uses the original 5 NM horizontal screen, continuous geometry and the interval from six minutes before onset to ten minutes after the encounter, limited to coverage. Decisions stay hidden in the trial until submission and first responses persist in this browser. The two participants have different briefing interfaces. Participants may have seen saved plans elsewhere in the app. The selected trials do not measure historical controllers’ performance. No paid requests or changes to the live replay occur.

## Coverage and interpretation

The [adsb.lol archive](https://github.com/adsblol/globe_history_2026) for November 13 passed SHA-256 checks against the replay lab manifest. The 69,327 archive traces included 63,025 standard six-digit addresses globally. A total of 5,741 addresses had ADS-B or ADS-R samples in the high ZTL boundary projected down to the surface. Of these, 5,657 supported paired playback. The 84 remaining addresses lacked a usable continuous airborne segment. Identifiers can be reused and receiver coverage varies. This is not a count of all aircraft actually handled by Atlanta Center.

We split at ground transitions and gaps over five minutes, then cut at exits, large jumps, air gaps over 100 seconds or surface gaps over 45 seconds. Each retained segment needs three airborne samples spanning 20 seconds. There are 11,683 estimated legs and 13,292 displayed segments. Short interruptions can split a flight. Standalone ground tracks are excluded. Up to 30 minutes of adjacent ground observations are retained on each side, split across turnarounds. The solver input archive originally retained observations with nominal minimum intervals of 12 seconds aloft and 3 seconds on the ground. Recorded playback now merges the intermediate reports back in.

Endpoint evidence uses full-day tracks before geographic clipping. Paired transitions use the local replay lab demand records. Ground proximity uses the nearest airport within 2.5 NM. A low-altitude estimate requires proximity within 4 NM and 1,600 ft of field elevation, at least 125 ft of climb or descent near that endpoint and a check for truncated day boundaries. The airport search excludes heliports, closed fields, water and balloon bases. These are uncertain matches, particularly for helicopters, private strips and dense airport areas. Both endpoints have evidence on 8,173 segments. Unknowns stay visible.

The [FAA NASR](https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/) October 29 cycle supplies fixes, navaids and airway links. A nearby fix within 0.65 NM of the track is a candidate. Closest matches take priority within 2 NM along track. Airway names require a nongap edge between consecutive fixes with limited excess distance. 591 segments have at least one such link. Proximity can produce incidental matches. The data cannot establish filed routes, flight rules, clearances, airway eligibility or actual controller jurisdictions. Boundaries and facility metadata use November 26 NASR.

## Model and agents

The simulator starts at the recorded entry time and uses smoothed guides through inferred fixes, retaining observed bends in gaps. It integrates distance over ground speed with interpolated NOAA GFS winds, speed changes bounded by 1.5 knots per second, vertical rates bounded by +2,880 and −3,300 ft/min, and speed-dependent turn shaping. Observed profiles inform targets. A track-constrained reconstruction is not an independent prediction. Simulated time is clipped at UTC midnight, so late flights may not reach every guide.

Surface movement uses observed geometry, modeled acceleration and braking, a 15-knot taxi target and inferred runway direction. Named taxi legs require proximity and heading agreement with a mapped centerline. Ground and tower objects are separate for controlled airports with activity. A tower reserves arrival slots first and delays conflicting departures using 65-second spacing on the inferred runway. There is no independent gate assignment, full taxi conflict solver, wake-category model or arrival sequencing. Uncontrolled fields receive advisory messages only.

The 98 local controller instances are deterministic, with separate facility identities, traffic state and runway reservations. Terminal assignments use airport service providers with distance and altitude gates. Four geographic quadrants approximate center sectors. Handoffs and instructions are simulated. A screening pass tests a temporary altitude offset for eligible level encounters against sampled nearby traffic, then rechecks the resulting trajectories. Recorded controller transcripts and actual handoff data are unavailable. The baseline uses no paid API calls.

## Evaluation

- Each side counts observed or modeled surface transitions and sums distance, duration and surface time. Arrival and departure totals inherit coverage from the recording. Differences in time of first ground sample measure touchdown timing, not airline punctuality. Horizontal differences average synchronized airborne samples every 30 seconds within each segment, then weight the segments equally.
- The comparison scans recorded positions and the current simulation with the same detector. It recomputes after verified changes. The two rows count airborne and surface proximity episodes separately. The combined row adds the two counts, without weighting severity. Rates use sampled aircraft-hours in each category. The runway row only has modeled tower slots. ADS-B does not establish controller clearance times.
- Simultaneous airborne samples must be at or above 10,000 ft, less than 5 NM apart and below the vertical threshold of 1,000 ft (2,000 ft if either aircraft is above 41,000 ft). Surface samples require both aircraft on the ground, distance below 0.025 NM and at least one speed of 4 kt or greater. Sampling intervals are 10 and 2 seconds respectively, with pair detections merged across gaps up to 90 and 15 seconds within a segment pair. Short events can be missed. Historical alerts do not establish which separation rules applied or whether ATC made an error.
- The long-stop diagnostic counts surface alerts where at least one track has contiguous ground samples spanning over 60 seconds within six metres of its position at alert onset. This includes time on either side of onset. It does not identify the reason for a stop.
- The older 15-second screen remains part of the initial path generator. The comparison uses the controller screen on both sides instead of those archived totals.
- Fuel is a modeled airborne estimate for 5,098 segments with supported OpenAP type grids. Initial mass is 80% of maximum takeoff weight at segment entry, reduced by modeled burn. Speed, altitude, mass and vertical rates are clamped to grid bounds. No ground fuel, measured fuel or scheduled arrival data are available.

## Stationary tracks

The replay treats a segment with three or more observations spanning at least 20 seconds as stationary when all observations are within 12 metres of the first, reported speed stays at or below 3 kt and altitude spread is at most 100 ft. It keeps the full observed duration, uses a fixed simulated position with zero speed, suppresses simulated flight clearances and shows a dot with no track direction. A ground report anywhere on such a segment is used as evidence of a surface stop. Recorded telemetry still comes from the original samples. Nine packaged segments meet this heuristic, including N652AM at Chattanooga. A hover with little altitude variation can also meet these criteria.

For partial stops, the map stabilizes nearby points and limits rotation over short distances without changing the raw positions used for conflict checks. Original segment IDs, controller case IDs and saved decisions stay intact. The full-day tests check these corrections against the existing controller totals.

## Sources and rebuild

Airport positions and runways use [OurAirports](https://ourairports.com/data/) and FAA NASR. Surface layers use [FAA airport mapping](https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/ArcGIS/rest/services/AM_Taxiway/FeatureServer) and © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) via Overpass. Geometry snapshots are not all contemporaneous with the flight day. The derived track and map database is offered under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), also included in licenses. The gzip-compressed JSON files in public/ztl contain the complete distributed database. Additional model and map credits appear in README.md. For research simulation only. Never use for navigation or operational control.

Rebuilding is optional. It requires the existing adsb-replay-lab under your home folder, the original split tar files and free source snapshots, Python with scipy, shapely 2 and orjson, and Node. Create a scratch directory with traces/ and the Nov 26 NASR CSV archive nav.zip. Run scripts/extract_ztl.py with the split tar directory and scratch/traces as positional arguments. Run scripts/surfaces.py with the scratch directory to retrieve FAA polygons. For osmways.json use an Overpass JSON query for ways tagged aeroway=taxiway in the bounding box (31.25,-88.4,37.4,-79.7) with tags and geometry. Run scripts/routes.py with the scratch directory, then node --max-old-space-size=4096 scripts/simulate.js scratch/visits.json. Keep source snapshots fixed to reproduce results. Newer public data can change outputs.

A final cartographic step adds OpenStreetMap runway lines at fields without endpoint pairs. Use the same Overpass query with aeroway=runway and run `node scripts/runways.js scratch/runways-osm.json`. Associations by midpoint are approximate and are never used for issuing clearances. 608 of 744 airport records have runway geometry and 266 have mapped taxiways. Missing coverage is common at private strips. Airport positions outside ZTL are not included.

## Local conflict resolution and OpenAI escalation

The November 13 ZTL replay includes an additional local pass after the baseline. Run `node --max-old-space-size=4096 scripts/hybrid.js` after regenerating the paired tracks. The generated `public/ztl/hybrid.json` contains trajectory changes and a queue of unresolved events. Changes to the dataset or solver require a new versioned result directory before rebuilding. Previously saved browser decisions from the event-based model are separate and do not apply to this version.

The extra scan uses airborne samples every 10 seconds above or at 10,000 ft, lateral distance below 5 NM and vertical distance below 1,000 ft (2,000 above 41,000 ft). Surface samples every two seconds flag pairs closer than 0.025 NM when at least one aircraft moves at 4 knots or faster. The runway check compares modeled clearance times on reciprocal runway identifiers using 65-second slots. These are simulation exercises, not regulatory findings. The screening definitions differ from the original 15-second daily evaluation.

| Screen | Before local pass | After local pass | Eligible for escalation |
| --- | ---: | ---: | ---: |
| Airborne | 633 | 171 | 171 |
| Surface | 622 | 546 | 543 |
| Runway | 138 | 138 | 138 |

Three surface events could not be assigned to a modeled controller. The original metrics table still describes the baseline. The before-and-after counts above describe the additional local pass. Neither set of numbers measures GPT performance. The audit log separately counts verified changes and unresolved proposals.

For each pair the solver tests changes on either aircraft. Airborne trials use vertical offsets, alternate vertical profiles, speed changes and lateral vectors. Ground trials adjust taxi timing or delay release. Tower trials delay an eligible departure. A separate checker tests bounds, neighboring traffic and continuity, including return to the timed route. Unresolved pairs are screened again immediately before each external request. No API call occurs if the conflict disappeared or the solver now has a verified solution.

### Using the controller panel

Open **Run details** or the running status in the ATC Instructions tab and expand **Prepare remaining decisions**. Choose the whole UTC day or a selection starting at the current time, respecting the ATC filters. **Start paid escalations** processes the selection, with one OpenAI Responses API call for each remaining edge case. There is no app-imposed request count limit. Loading and playing a replay never starts a paid job. A previously started job continues during playback and when the browser closes. Keep the Node server and Mac running. Use **Stop after request** to stop after the current case. The worker stops on the first provider error, including insufficient credit, authentication, timeout or throttling. The open dashboard displays errors and progress. No email or external alert is sent.

The server reads `OPENAI_API_KEY` from the environment or `api-keys.env` and defaults to `gpt-6-luna`. A server environment variable `OPENAI_MODEL` can select another compatible model. The national view uses its separate earlier review workflow. All ZTL tabs share completed results under `data/ztl-20261113-luna-rag-v3/`, outside the public directory. After an interruption, start the remaining selection again. The server skips saved results. Requests interrupted before saving can still incur a charge.

### Controller context and FAA retrieval

The [Atlanta Center retriever](docs/artcc-retrieval.md) selects dated ARTCC clauses from JO 7110.65, JO 7210.3 and scoped notices. Fleet review adds this evidence only for modeled Center cases. The paired benchmark is independent of the archived full run. The ARTCC CLI modes document their own billing and checkpoint behavior in the linked guide.

TRACON, Tower and Ground use the existing common and role briefings with BM25 over the original operating and training passages. The manual search is scoped to ARTCC. FAA source IDs from archived decisions still resolve to the original pages. A citation indicates the model referenced a supplied passage. It does not establish compliance.

Each request includes the pair's aircraft types, inferred routes and endpoints, predicted states, nearby traffic, controller activity, failed local trials, modeled runway timing, estimated fuel, available nominal performance data and archived weather. METARs are limited to observations at or before the encounter within 90 minutes. Missing reports stay empty. Requests use `store: false`. The included compressed files in `manuals/` are ready to use. The optional `scripts/index-faa.py` rebuild requires PyMuPDF, the pinned PDFs as `atc.pdf` and `training.pdf`, an IEM `metar.csv` in the same input folder, the parent folder's `visits.json` with archived winds, and the original replay performance archive.

### Inspecting Luna's traffic context

Open the controller panel and choose **View Luna request** on a new decision. The viewer reads the actual saved request body, including the model instructions, the FAA excerpts and the structured response schema. The **Decision guide** section appears for cases processed with the latest planner. The two-aircraft scenario uses indices 0 and 1. Other segments have local identifiers prefixed with T. Those identifiers connect reservations, facility messages, traffic and taxiway activity. Compressed bodies are stored in `data/ztl-20261113-luna-rag-v3/context-<case>.json.gz` without transport headers or API keys. Requests made before archiving was enabled have no body to display. The viewer uses only the loopback server.

Read [the replay briefing](manuals/replay.md) for the fields and assumptions. The new inputs use more tokens per escalation. Each escalation still sends one request. A replay or inspection does not call OpenAI.

- All known runway reservations for involved airports are grouped by physical runway for the day. Nearby slots are tied to aircraft within 15 minutes of onset or a participant's slot. Missing runway designators are marked separately. Timing guidance tests integer slot shifts up to 900 seconds in either direction. The guide considers the entire schedule, including reciprocal ends, other participants and third aircraft. A viable slot alone cannot prove separation.
- The planner checks baseline proximity once per second. Local traffic includes every simulated match up to 30 NM for an air case or 3 NM for a surface or runway case, within 5,000 ft and in the same phase. The time range covers six minutes before onset through ten minutes after the encounter. Tighter contacts are checked across the full original segment. No fixed top-ten list is used. Changed trajectories can still encounter new traffic.
- Aircraft timing includes facility responsibility, availability, reserved windows, runway occupation, taxiway access and estimated use, stop opportunities, baseline vertical-rate exceedances and later segments. These rely on sampled tracks and the available centerlines. They do not establish actual permissions or closures. Positions are denser near the encounter. The full high-resolution tracks stay local.
- The decision guide summarizes runway delays, taxi timing and altitude bands for a sample maneuver duration. For positive stop and release options within the slot preview, it also projects downstream traffic through the end of the segment at one-second resolution. The preview approximates fractional release times and assumes other aircraft do not change. These partial calculations inform the model. They never override the independent screen. Earlier structured proposals affecting the same participant and their recorded outcomes are included where available. There is no additional paid retry loop.

### Expanded controller

The controller can describe any proposed intervention. It also supplies a machine-readable trajectory change for either participant or one per participant in a joint plan. Free text is never executed. The verifier accepts the complete package or leaves both tracks unchanged. Unsupported effects, absent fixes, missing surface geometry and coordination outside the simulated facility are recorded with an explanation. The earlier controller's saved results remain visible, with a separate count for the expanded controller.

The new planner supports the following simulation effects.

- Temporary combined altitude, speed and vector profiles, or a vertical offset sustained to an airborne segment exit. Timing is chosen within the available tracks. The older deterministic solver still searches its small grid before escalation.
- Pace changes that shift downstream timing, direct legs and route changes through named fixes available on either recorded route. Route legs connect the requested fixes to the selected segment endpoints. Sharp turns, overspeed and discontinuities can fail screening.
- A racetrack hold or a simplified climbing go-around followed by another approach. These add time to the track. This replay does not implement published missed approach procedures.
- Low-speed stops, release delays, taxi timing changes and connected paths along named taxiway centerlines. A reroute through a runway requires clearance that the replay cannot establish.
- Reassignment between mapped parallel runways where runway geometry and the available ground track permit a continuous transition. An unmapped taxi connection blocks the change.

The verifier independently screens trajectory data, control authority, replay coverage, maneuver windows, speeds, vertical rates, turns, runway slots and proximity to traffic, including the other aircraft's proposed path. It uses simplified limits, including a 5,000–45,000 ft airborne profile envelope. The coordinated check samples traffic every second over affected intervals. It never treats a citation or the model's description as approval. Accepted paths and retimed operational messages are persisted together. The original scan and aggregate metrics remain the baseline. There is no full-day rediscovery between requests. These approximate checks cannot establish real flight safety, terrain clearance, wake separation, complete runway occupancy, interfacility permission or compliance with local procedures. This is an offline research replay only.

### Playback and throughput

Both views start at 5× and remember their most recent speed separately in this browser. Change speed beside Play, even during playback. Pick **Custom…** to enter a whole-number multiplier from 1 to 600 in Atlanta or 1 to 120 in National view. Press Enter to apply or Escape to cancel. Speed changes do not modify saved decisions or trigger new requests. Without the featured plan or if an active job has not reached it, Atlanta starts at midnight UTC. Its worker processes cases ahead of playback, one at a time. While a run is active, playback waits at the earliest segment start of any pending participant. Scrubbing can inspect later positions, but Play waits for the worker to catch up. Stopped runs replay the decisions already saved. API failures stop the worker. Opening the replay never starts a paid job.

Run `node scripts/benchmark.js` for an offline pacing estimate. The estimate uses only the latest available context revision when archived decisions are available. It evaluates a serial worker against all 852 case deadlines, using the observed 95th-percentile time per request and a 1.2-second polling allowance. The estimate assumes a 40-case head start. The estimate uses the initial 5× default. At higher playback speeds the clock may reach the pending decision boundary sooner. A fresh run can buffer, particularly near the beginning or during latency spikes.
