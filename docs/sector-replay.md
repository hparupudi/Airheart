# Sector replay across the Atlanta region

Open **Conflicts** in Atlanta Replay. Sector replay is the only evaluation mode in this view. Use the source selector to compare Recorded ADS-B with the active simulation (Combined plan or a saved review). The first table shows what changed on the selected paths. Expand **Controller activity** for peak workload, limits and handoffs. Expand a controller name for its coordination partners. Select an encounter time and open **Details** for the sector assessment and historical evidence. The offline comparison scripts retain the original historical, inferred and Monte Carlo analyses. ATC Instructions still displays the archived replay log.

## Predictive control

Open **Conflicts**, select a simulation and click **Run predictive control**. The local run takes the active plan as its starting point. After the rescan, **Controller instructions** lists proposals, responses, coordination partners and recoveries. Click an instruction time to inspect the pair on the map. **Restore original paths** removes the in-memory changes. Switching review plans also resets the experiment. On the recorded source, **Forecast recorded traffic** generates warnings only. Saved plans, ADS-B observations, the historical instruction log and the retrospective trajectory trials stay separate.

To run the predictive study from the repository root, use Node 22 or later. Choose a separate output directory per run.

```sh
npm run predict -- /tmp/airheart-control 600 all
npm run predict -- /tmp/airheart-short 120 Plan monitor
npm run predict -- /tmp/airheart-long 600 Plan monitor
```

The arguments are the output directory, lookahead in seconds (120 through 900 in 15-second increments), source (`all`, `Plan`, `Luna`, or `ADS-B`) and optional `monitor` for unchanged paths. The all-source run includes Luna when the matching verified review is present. At short horizons a maneuver that cannot complete within the lookahead is withheld. The independent ledger exercise in `npm run causal` retains its own 120-second authorization checks.

### What happens on each tick

1. The simulator advances by 15 seconds. Each deterministic desk receives observations of its assigned aircraft. The sensor adapter samples the current state of generated aircraft, including any pilot response. For recorded traffic it only uses reports already received, projecting the last report forward for at most 30 seconds. Surface traffic is outside this airborne loop. The agents have no access to the future encounter list, full track or scheduled endpoint. The simulation itself follows the starting plan between commands.
2. Each desk projects track and speed, extrapolating the observed vertical rate for up to a minute. It accounts for accepted maneuvers and recovery. A spatial index routes nearby projections to the relevant desks. The predictor solves for simultaneous entry inside 5 NM and 1,000 ft between forecast vertices. This geometric alert screen is more general than a modeled separation finding.
3. Both owners probe cross-boundary threats. A confirmed forecast with 105–240 seconds until predicted entry can trigger proposals on steady traffic. The controller also checks nearby aircraft for secondary conflicts, requests approval from the peer and projected downstream sectors and negotiates transfers. Projection, geography, staffing and response times are model assumptions.
4. Only generated aircraft are eligible for instructions. Options include a heading adjustment, speed change, temporary altitude offset or slowing a trailing aircraft for sequencing. The response starts after a 15-second delay. Changed ownership, missing contact, a pilot unable to comply, a veto or a failed recheck can block the instruction. Vertical changes require two minutes of level observations on both generated trajectories. The model uses a simulated control envelope, with no airborne interventions below 9,000 ft at issue or by tower and final desks.
5. Each succeeding scan sees the updated positions. A renewed threat triggers reassessment. When feasible, the controller can coordinate an early return from an altitude change. Otherwise the simulation records the concern and continues monitoring. The pilot model smoothly rejoins the nominal track. This simplified response omits full aircraft performance, terrain, communications and procedural validation. Research use only.

### Predictive study on 13 November 2026 UTC

| Replay | Supported before | Supported after | Accepted instructions | Completed | Early returns |
| --- | ---: | ---: | ---: | ---: | ---: |
| ADS-B monitoring | 5,015 | 5,015 | 0 | 0 | 0 |
| Combined plan | 4,350 | 4,342 | 72 | 71 | 4 |
| Plan + Luna | 4,344 | 4,339 | 72 | 71 | 4 |

Each simulated arm had 90 proposals and 18 cancellations. One track ended before its rejoin could be confirmed. The combined plan accepted 30 altitude, 32 heading, four speed and six sequencing changes. Plan + Luna accepted 30 altitude, 31 heading, four speed and seven sequencing changes. The independent sector rescan found no new supported episode without an overlapping baseline episode for the same pair. That test does not establish that every remaining episode improved or that the maneuvers would be safe. The policy was developed and checked on this day. These are in-sample research results.

### How early were the warnings?

The following comparisons hold the paths fixed and turn off instructions. A warning is a continuous series of positive scans for one pair. For each supported baseline episode, match the first unused earlier warning for that pair whose initial predicted entry falls within 60 seconds of actual modeled entry. Each warning can match at most once. Long-running warnings can drift outside that tolerance. The metric measures the initial prediction, even when a later scan revises it.

| Source | Lookahead | Alerts | Matched episodes | Median lead for matches | More than 5 minutes early |
| --- | ---: | ---: | ---: | ---: | ---: |
| Combined plan | 2 min | 22,361 | 2,218 | 59 s | 0 |
| Combined plan | 10 min | 50,136 | 2,066 | 58 s | 164 |
| ADS-B | 2 min | 31,501 | 2,222 | 47 s | 0 |
| ADS-B | 10 min | 70,785 | 2,248 | 53 s | 253 |

The longer window adds earlier warnings for some pairs and increases alert volume substantially. It reduced the total matched episodes on the combined plan. The geometric screen includes non-conflicts and repeated or inaccurate forecasts. Do not interpret alert totals as actual losses of separation. For the active runs, the summary compares warnings generated during control to the original supported baseline.

The predictive output contains source hashes, per-arm statistics, warning and order logs, controller workloads and a before/after audit of changed episodes. The original sector replay below supplies the independent scoring rules.

## Fixed-path study and retrospective trials

Run the fixed-path study from the flight-lab root with Node 22 or newer.

```sh
npm run sectors -- /tmp/airheart-sectors
npm test
```

The study needs no credentials and makes no network requests. The saved Luna arm runs only if the local verified review exists and its hashes match the packaged schedule. Use a separate output folder for each run. ADS-B paths are never changed. The browser runs the fixed-path comparison. The command also performs a separate, retrospective trajectory experiment on copies of each simulated plan.

To compare with a saved run from the previous sector model, supply its directory as a second argument, for example `npm run sectors -- /tmp/new-run /tmp/previous-run`. Use separate directories. The script checks source hashes and pairs previous flags to current encounters by flight segment IDs and exact closest approach time. The study archive includes the previous baseline in `previous/`.

## Fixed-path results for 13 November 2026 UTC

All counts refer to continuous airborne proximity episodes. One pair can have multiple episodes. Compare each row to its own earlier result. The simulations are alternative plans. All three use the same source data as their respective baselines. Surface scheduling is reported separately. The results measure changes in model classification. Actual clearances and operational safety cannot be established from these data.

| Replay | Episodes | Prior flags | Updated flags | Prior supported | Updated supported | Unsupported flags now | All episodes under review |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| ADS-B | 17,491 | 5,732 | 5,192 | 5,461 | 5,015 | 177 | 1,866 |
| Combined plan | 14,165 | 4,961 | 4,475 | 4,761 | 4,350 | 125 | 1,471 |
| Plan + Luna | 14,159 | 4,955 | 4,469 | 4,755 | 4,344 | 125 | 1,471 |

The flight-rule change removed 540 ADS-B flags (9.42%) and 486 in each simulation (9.80% and 9.81%). No new flags appeared. Every removed flag changed in the inferred evaluation before a sector authorization. Of the 540 ADS-B changes, 252 became sequencing, 137 advisory, 137 no obligation and 14 modeled compliant before the telemetry check. Callsigns starting with AUB or CXK appeared in 469 of these 540 episodes and in 402 of 486 for each simulation. This sensitivity to a small set of operator prefixes limits generalization to other days.

The supported comparison applies the same quality check to each side. It removes 446 supported flags from ADS-B (8.17%) and 411 from each simulation (8.63% and 8.64%). The difference between updated flags and updated supported conflicts remains under review. Other unsupported episodes also stay under review, even when the model predicted an advisory. Supported means the trajectory passed telemetry checks. Flight rules, controller permissions and procedure eligibility are still simulated.

The optional trajectory trials reduced supported conflicts to 4,340 for the combined plan and 4,338 for Plan + Luna, with no new modeled flags on rescan. The browser uses unchanged paths.

## Tower coverage and interpretation

- Flight rules use aircraft type, operating context and a scoped list of recognizable operators for missing or unclassified types. A generic three-letter callsign followed by digits gives no airline credit. Class A occupancy, explicit evidence and the existing wake model remain separate checks. Inference scores are uncalibrated.
- The catalog covers 124 runway ends at 35 towered fields. It normalizes names such as 3L and 03L. Of these, 110 pass the runway checks. Fourteen ends across KBHM, KCLT, KHUA, KLSF, KMXF and KTOI are limited to reference geometry for the new tower procedure. KHUA and KLSF have no validated ends. The existing instrument procedure model uses its own surveyed axes and allowlist.
- Tower context is assigned at closest approach within 5 NM and below 2,500 ft above field elevation for both aircraft. The replay considers the owning tower or a unique nearby field. This is a geographic proxy. In the airport comparison CSV, Other airspace covers remaining episodes. An airport with zero matched episodes can still have active controllers.
- A continuous window of up to three minutes either side of closest approach provides candidate runway alignment, downwind, base and final legs. A descending approach followed by a runway surface sample and renewed climb suggests a touch-and-go. A low runway pass and climb without surface evidence suggests a low approach. The tower can recommend sequencing or protecting the climb-out. These advisories do not alter paths. Short tracks and telemetry gaps can hide a touchdown. No event met the touch-and-go test in this scan. The study found 638 candidate traffic-pattern episodes and 196 low approaches on ADS-B, and 507 and 160 in each simulated plan. These categories overlap and include reviews.
- The separate close-parallel visual scenario draws on [FAA same-direction tower operations](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_8.html). The simulation conservatively tests validated axes from 500 to below 2,500 ft apart, known modeled wake categories F through I, aligned descending approaches throughout, weather, tower ownership, traffic exchanges and acknowledgment. It rejects missing support, wake ambiguity and unvalidated scheduled ends. These thresholds define a research subset. No episode received this new credit. The existing monitored instrument model remains limited to specifically configured hub procedures.
- **Supported conflicts** is the default filter. **Unsupported flags** shows flagged episodes that fail the support screen. **All telemetry reviews** also includes otherwise unflagged episodes with incomplete track support. The existing 30-second archive gap policy, ambiguous reports, implausible jumps and other invalid samples can trigger review. Exact generated segments use the planner's trajectory. The same checks apply to recorded background in both simulations.
- KPDK fell from 54 to 6 flags on ADS-B and from 61 to 23 in each plan. With matched support the changes were 45 to 6 and 53 to 23. Find CXK130 and YEL51 at 00:00:36 UTC under **All telemetry reviews**. The inferred VFR/IFR pair yields an advisory, with candidate runways 03L and 03R. A 39.52-second gap prevents confirmation of CXK130's alignment or touchdown. Both flights use the same archived paths in each arm.

## Sector assignments and controller state

Sector replay runs deterministic agents in `public/ztl/sector-agents.js`. Each controller maintains its own assigned aircraft, pending inbound reservations and traffic point-outs. The network routes messages, schedules boundary crossings and looks up the owners of an encounter. Each owner evaluates its own aircraft and can veto a proposed action. A point-out identifies the other aircraft and controller without copying the other traffic list. Coordination partners reflect replayed handoff offers, point-outs and surface coordination. They do not establish published sector adjacency.

| Controller role | Maximum aircraft per controller |
| --- | ---: |
| Final | 6 |
| Tower | 8 |
| Ground, Approach, Departure, other TRACON | 12 |
| Center and remaining tracking areas | 15 |

These are configurable workload assumptions. They have no calibration to real staffing or human performance. External and advisory areas only track aircraft. Each jurisdiction assigns new entries and accepted offers to the first available controller with a free slot. The replay opens another controller in the same jurisdiction when needed, with no limit on staffing. Numbered positions such as KATL Approach #2 share geographic coverage and runway or stand schedules. They do not create new geographic boundaries. Existing flights keep their assignments until a successful transfer, a break in the recorded track or exit. Accepted offers reserve capacity before check-in, and failed or cancelled transfers release the reservation. Peak counts include only aircraft in control.

In the 13 November combined plan, A80 Approach previously peaked at 63 simultaneous aircraft. The updated replay used six A80 Approach controllers with a maximum of 12 each. The plan and saved Luna runs each opened 36 additional positions across the replay area. Recorded ADS-B opened 39. These are distinct positions used over the day, not concurrent staffing estimates. Conflict classifications and transfer outcomes were unchanged in all three comparisons.

 Ground and Tower coordinate scheduled movements. Approach and Departure divide terminal flows by direction relative to the hub. A track on a unique inbound axis within 12 NM and below 4,800 ft above the airport can enter Final. Local tower and surface geography takes precedence. Other facilities continue to use the packaged provider data. Aircraft beyond the modeled area receive an external label.

The path defines a retrospective sequence of offers. The replay samples vertices and intermediate points at intervals of at most 15 seconds, refining a detected boundary to 0.2 seconds. Very short transitions can be missed. Receipt, simulated check-in and transfer have distinct states. Transfers require a current version, a reachable receiver, capacity, a successful check-in and revalidation at the crossing. Offers with less than two seconds of lead are deferred. A refusal keeps the donor in control and blocks its authority for the displaced flight. An unbroken position history persists until transfer or track exit. The simulation can look ahead and does not claim causal prediction.

Use sectorReplay(report, world, key, policy, profile) to test different conditions. The policy accepts offline position IDs, per-position capacity, lostContact and noReadback flight IDs, denied actions in deny, and an optional review callback. Set `policy.capacity` by jurisdiction, for example `{capacity:{"KATL Approach":10}}`. A positive value applies to each controller in that jurisdiction. Zero refuses incoming transfers and cannot be used to initialize traffic. The scenario profile can disable fusion, parallel, visual or monitor, restrict sites and runway pairs, or narrow the UTC interval. No LLM runs autonomously. The saved Luna review, when selected, is a starting plan.

The 20 main sector rings in public/ztl/sector-volumes.js are transcribed from [ZTL 7230.2Q Change 2, chapters 7–10, NTSB attachment 18097108](https://data.ntsb.gov/Docket/Document/docBLOB?FileExtension=pdf&FileName=8+-+ATC+-+Attachment+7+-+ZTL+ARTCC+Procedural+Documentation+-+Redacted-Rel.pdf&ID=18097108). These are historical chart geometries. The model uses the east configuration, extends altitude bands to the next floor, and excludes variable delegations and special shelves. It cannot reconstruct the actual 2026 sector split. Outside a unique chart match, low, high and upper cells use separate sets of nearby airport anchors clipped to the replay polygon. Their IDs begin with Model. Archived views retain their original quadrant scheme. See [FAA sector configuration](https://www.faa.gov/air_traffic/publications/atpubs/foa_html/chap6_section_1.html).

## Procedure assumptions and limits

The simulated profile permits identified fusion surveillance at KATL and KCLT within 30 NM and up to 12,000 ft. Only paired inferred IFR flights with matching hub ownership, usable telemetry, coordinated permissions and no applicable wake restriction qualify. The 3 NM test uses the minimum horizontal distance over the episode. The model checks coverage, wake and alignment at track vertices, closest approach and samples up to three seconds apart. It can miss changes between samples. The underlying inferred model and 5 NM candidate search retain their existing limitations.

Instrument parallel credit requires an explicitly permitted pair of distinct centerlines, inbound alignment before and throughout the encounter, descent, matching valid scheduled ends when available, and simulated monitoring. The instrument model uses a 4,300 ft threshold for its independent profile and tests modeled dependent stagger below that. It does not establish actual published approach eligibility, surveillance, runway operations, or staffing. The simulated visual exchange requires adequate packaged airport weather, forward visibility geometry, separation before and after, no target merge, controller consent, a modeled sighting and a modeled readback. Airport observations cannot establish actual in-flight visibility. The model excludes unsupported telemetry from these reductions. The visual and parallel assumptions use a limited subset of the repository's research predicates. See [radar separation](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_5.html), [approach procedures](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_9.html) and [visual separation](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_2.html).

Surface release, reservation and hold recommendations do not retime the saved airport schedule. The optional trial pass uses bounded altitude changes on generated aircraft, exact rejoins and unchanged surface and runway times. It rejects sector changes during the maneuver, out-of-scope times, procedure-limit failures and paths rejected by makePlan or checkPlan, including the conservative guard. The post-trial scan rejects new or moved modeled conflicts based on pair and exact start and end times. This is a simulator experiment, with no assurance about unmodeled constraints such as terrain or local agreements.

## Files

- summary.json records inferred shortfalls in before, pre-screen sector flags in rawFlags, supported conflicts in after and supported conflicts on revised trajectories in afterTrials. The comparison section uses the prior fixed-path flags. The top-level retained counts retained handoffs. effects.retained counts pre-screen flags.
- The episodes files provide results before and after telemetry checks, inference, runway candidates and the prior flag when compared. tower-coverage.json lists validation exceptions.
- ADS-B.json, Plan.json and Luna.json contain initial assignments, offers, check-ins, transfer outcomes, position counts, surface decisions and per-encounter decisions. All times are seconds since midnight UTC. IDs are flight segments.
- The revised files give a full second replay on the edited plans. The paths files give the changed trajectories. Original schedules and saved decisions remain untouched.
- inputs.json records the source hashes and the scenario settings.
