# Airheart

[Live Atlanta replay](https://airheart-six.vercel.app/) · [Replay documentation](ZTL.md) · [Research methodology](docs/center-study.md)

Airheart is an offline air traffic research simulator for Atlanta Center (ZTL). It reconstructs November 13, 2026 UTC ADS-B trajectories, builds an independent modeled fleet and airport schedule, compares deterministic and learned conflict-resolution approaches, and visualizes the results under shared research separation profiles. The dashboard includes airspace, traffic, conflicts, ATC instructions, simulation and analytics.

See the [offline research replay](docs/atc-replay.md) for the causal runner, transfer exercise, dated FAA source comparison and coverage limits. Run `npm run causal` for three local fixtures or `npm run build` for the static demo.

The home page opens [Atlanta Replay](ZTL.md). The map, airport schedule, decisions, and comparisons share one UTC clock. Old mode links and the former national page open the same workspace. No keys are required for playback or for reading saved Luna results.


The core replay runs locally on Node.js 22 or newer with no npm dependencies or API keys. The public Vercel deployment is a static replay, not a live operational control system. PPO training notebooks use Python, NumPy and PyTorch.

**Simulation only.** Do not use the displayed tracks, maneuvers, fuel estimates, restrictions or metrics for real flight operations. This app has no connection to aircraft or real ATC systems.

## Predictive control

In Atlanta Replay, open **Conflicts → Sector replay** on the simulated plan and select **Run predictive control** to run deterministic controllers locally with a 10-minute horizon and 15-second updates. Inspect the controller instructions, then restore the original simulation at any time. Recorded traffic supports forecasting only. Run `npm run predict -- /tmp/airheart-prediction 600 all` for the independent rescan. See [prediction results and limitations](docs/sector-replay.md#predictive-control).

## Separation research

Atlanta Replay opens on the full-day standardized solver + Luna plan. **Analytics → Fleet metrics** links to the original, solver and Luna [Center study](docs/center-study.md) results. Select a UTC time in **Conflicts → Center benchmark** to compare the aircraft paths. Switch the profile in **Simulation → En-route separation**.

In **Conflicts**, choose a sector replay source to assess ADS-B or simulation independently. It checks runway context across all 35 packaged towered airports. The default list shows conflicts with supported telemetry. Select **Unsupported flags** for shortfalls needing review, or **All telemetry reviews** for every unsupported episode, including advisory cases. Expand **Controller activity** for per-controller limits, peak aircraft counts and handoffs. Select a controller to see coordination partners. Run `npm run sectors -- /tmp/airheart-sectors` for the fixed-path comparison and guarded trajectory trials. See the [sector study](docs/sector-replay.md) for the assumptions, results and limits.

Open **Conflicts** or **Analytics → Paired benchmark** for the common airborne comparison and separate operational assessment. Select an encounter time, then **Details** on the map. Flight logs also link to encounters. The archived planner objective and sampled dashboard retain their original definitions. No synchronized historical ATC clearances are available.

See the [separation engine, dated FAA inventory and study](docs/separation-engine.md) for the evidence contract, uncertainty settings, validation limits and November 13 results. Run `node --max-old-space-size=6000 scripts/separation-study.mjs /tmp/airheart-study` to generate the analysis locally from the packaged data.

The offline inferred and Monte Carlo comparisons are documented in [context-aware separation](docs/context-aware-separation.md). Historical findings remain verified-only. In inferred mode, every flight receives a modeled IFR or VFR assignment and every usable position receives an airspace class. Missing telemetry and other unverified facts are filled with labeled simulated values so each inferred encounter is either cleared or a modeled loss under the applicable IFR/VFR and airspace-class rule, with a simulated wake overlay for leader, path, relative altitude and table. Run `node --max-old-space-size=6000 scripts/context-benchmark.mjs /tmp/airheart-context` to classify the same November 13 trajectories under the upgraded modes.

## Wake separation and RVSM study

The December 31 update expands the versioned FAA aircraft-type index from the replay-only table to unambiguous Appendix A designators in JO 7360.1K, retaining the FAA weight class, consolidated wake turbulence category, ICAO category, source page and annotated designators. The shared type resolver also identifies unknown or ambiguous types without inventing an authorization.

The updated wake simulation and offline policy evaluate modeled leader/follower relationships, relative course, altitude and speed, splitting the comparison at relationship and threshold changes. The en-route wake research uses the larger of the baseline horizontal threshold and the applicable modeled wake minimum; missing categories retain the baseline with unresolved coverage. The separate RVSM study uses dated evidence and conservative unknown-status assumptions. The optimizer, candidate checks and final audit use consistent policy definitions in that study, while independent scans check the resulting full-fleet trajectories.

The existing published Center study counts are **not** replaced by the new wake/RVSM experiment. The experiment is offline and does not establish actual wake presence, surveillance, authorization or flight-specific separation. See [wake-study.md](docs/wake-study.md) for data provenance, assumptions, reproduction commands and audit limits. The CLI entry points are `scripts/prepare-wake.py`, `scripts/wake-study.mjs` and `scripts/audit-wake.mjs`.

## Reinforcement learning research (PPO)

The repository now includes five generations of Proximal Policy Optimization experiments. These are **offline research arms**, not the application's default controller. They use the same modeled November 13 fleet, replay assumptions and independent verification machinery, and include training notebooks, model weights, encoders, reproducible datasets or dataset generators, and evaluation reports.

| Version | Approach | Key result |
|---|---|---|
| [v1](ppo/README.md) | One-step masked actor-critic over the simulator's bounded maneuver menu; 1,249 synthetic encounters partitioned by aircraft, plus a verifier and reproducible CPU checkpoint. | Improved the context-aware solver's ARTCC count from 1,543 to 991 (versus 1,012 with the archived Luna pass). |
| [v2](ppo-v2/README.md) | Expanded training data, unseen-aircraft test, and eight training runs; actor increased from 8,305 to 32,289 parameters. | Highest-reward choice accuracy rose from 96% to 98% on the original test, but replay gains were small and inconsistent. |
| [v3](ppo-v3/README.md) | Four-step PPO with multi-aircraft interactions; 100,000 training, 4,000 validation and 4,000 test packets; 63,649-parameter actor and matched JavaScript/PyTorch encoder. | Standalone ARTCC net clearance rose to 913 standardized and 1,098 context-aware episodes. |
| [v4](ppo-v4/README.md) | Fine-tuning v3 in two live offline simulator processes; fresh verification, sequential commits, rollback, and a separate critic; 618 training cases and 141 validation cases. | Modest within-date improvement: 915 standardized and 1,103 context-aware ARTCC episodes cleared standalone. |
| [v5](ppo-v5/README.md) | Shared multi-agent sector policy with local observations, coordinated joint maneuvers, rolling 15-second updates, centralized critic and atomic offline verification. Trained on 5,938 joint decisions. | Lower standalone clearance than v4; remains an experimental architecture rather than a replacement. |

### Standalone full-day comparison

The values below are the **net reduction in modeled episodes**, not actual incidents avoided. All arms start from the same 13,292-segment modeled day (4,152 adjustable routes, 3,537 terminal locks, 5,603 fixed background segments). The above-10,000-ft and ARTCC populations overlap and must not be added.

| PPO version | Standardized >10,000 ft (2,384) | Standardized ARTCC (2,308) | Context-aware >10,000 ft (3,705) | Context-aware ARTCC (3,642) |
|---|---:|---:|---:|---:|
| v1 | 866 (36.33%) | 847 (36.70%) | 1,049 (28.31%) | 1,047 (28.75%) |
| v2 | 866 (36.33%) | 851 (36.87%) | 1,043 (28.15%) | 1,042 (28.61%) |
| v3 | 928 (38.93%) | 913 (39.56%) | 1,099 (29.66%) | 1,098 (30.15%) |
| v4 | 930 (39.01%) | 915 (39.64%) | 1,104 (29.80%) | 1,103 (30.29%) |
| v5 | 473 (19.84%) | 474 (20.54%) | 519 (14.01%) | 519 (14.25%) |

The independent deterministic solver and archived Luna plan remain separate baselines. The v1–v4 reports also compare PPO as a review pass after the solver and, from v2 onward, after solver + Luna. The active-profile audits require checks for new and worsened episodes as well as counts. The experiments share November 13 source traffic; within-date synthetic and replay results do not establish generalization to an independent day or operational safety. v5 has a distinct observation/action interface, so its results cannot isolate the effect of multiple agents.

### Reproduce the experiments

- Each version's linked README documents requirements, notebook setup, selected checkpoints, baseline bindings and evaluation commands. Earlier experiments were based on the [December 29 research snapshot](https://github.com/hparupudi/Airheart/commit/9b36ffd0b952a733c5a052b3833c8b361130e03f); preserve the matching simulator and model encoder when reproducing archived results.
- The v3 training inputs `ppo-v3/encounters.bin.gz` and `ppo-v3/packets.jsonl.gz` are included. The optional `ppo-v3/airheart-replay.zip` is a generated local artifact, ignored by Git because it exceeds GitHub's file limit and bundles local replay inputs. The [bundle generator](ppo-v3/bundle.py) rebuilds it from the matching NASR graph, original simulator snapshot and private checkpoints. See the v3 README for the required inputs and integrity checks. The later notebooks use the portable replay bundle for full-day evaluation.
- `npm test` runs the central offline suite; `node --test ppo-v5/sector.test.mjs` runs the separate sector-policy tests. The December 31 release passed 249 core tests and 4 sector tests. `npm run build` produces the manifest-pinned static public demo. PPO training data, checkpoints, private provider keys and local study folders are not part of the site's public build.

## Start

On macOS double-click **Start Airheart.command**. Keep the Terminal window open while using the app. If the server is already running, the launcher reopens it.

From this folder you can also run `node server.js` and open [Airheart](http://127.0.0.1:8787). Set `PORT` to change the port. Use the numeric loopback address. Run `npm test` for the offline test suite.

Use **Atlanta arrival** to follow a KATL approach, then **Taxi** in the flight inspector. Choose **Split** for the ADS-B comparison. **Simulation** lists departures, arrivals and holds. **ATC Instructions** combines simulated radio, handoffs, flight operations and review entries in [one log](TRANSFERS.md). **Analytics** compares proximity and coverage.

## Archived national simulator reference

The remaining sections are preserved historical documentation of the former national page, its providers, assumptions, data and verification. The current Atlanta replay uses the documentation above and [ZTL.md](ZTL.md). Its original HTML is preserved in `archive/november.html` outside the served directory. These instructions do not apply to Atlanta Replay.

1. **Split comparison** opens the November 13, 2026 replay at 00:44 UTC. The two maps follow the same UTC time and camera. Select a plane on either side or press **/** to search by flight or airport. Pan and zoom together. Green shows modeled movement. Blue shows the reconstructed ADS-B path. The elapsed portion is dashed. The bottom strip shows altitude, groundspeed and true track. Click the callsign for details.
2. Use **Space** or Play to advance. The double arrow advances one simulated minute. Switch to **ATC Instructions** to inspect predicted conflicts and apply maneuvers to the simulation. Switch back to compare without resetting. An empty alert list means no conflict is forecast in the lookahead period. Reset discards changes.
3. Filter by facility type, geographic region or either callsign. The history button shows applied instructions. **Analytics** shows realized on-time arrivals, fuel coverage, distinct separation losses and restriction overlaps. Export run downloads the simulated states, plans and history as JSON.
4. **Layers** controls boundaries, routes, fixes, wind arrows near aircraft, cities, restriction shapes, trails and labels. The starting view is centered on the contiguous US. Search for an offscreen flight to center it.

## Connect providers

Open `api-keys.env` in this folder with a plain-text editor. Paste the OpenAI key after `OPENAI_API_KEY=` and optionally the FlightAware key after `FLIGHTAWARE_API_KEY=`. Save, then refresh Airheart. The server rereads this file when needed. A key typed into the app takes priority, followed by a server environment variable and then this file. The file stores keys in plain text. Keep it private and exclude it from archives. You can leave it blank for session-only use.

**FlightAware** — Open Data sources. Enter an AeroAPI key or set `FLIGHTAWARE_API_KEY` on the server. Check your account, endpoint access, pricing and remaining allowance first. The default page cap is zero. The acknowledgment and a positive per-import limit are required. No paid calls are made on startup, reload or reset. A page cap cannot guarantee zero cost. [FlightAware billing guidance](https://support.flightaware.com/hc/en-us/articles/33213921155351-Where-Can-I-Request-A-Quote-For-AeroAPI) explains result-set fees and account monitoring.

Select **Import snapshot**, then **Load imported flights** when done. You can stop between requests or reopen Data sources to see progress. A new import replaces the previous in-memory job. Reloading starts the November comparison, and the last import remains available until server shutdown. The server spaces requests by at least 6.1 seconds, requests at most one page at a time, counts attempts conservatively and stops on rate limits or errors. A route lookup returning 404 is treated as missing data. An already submitted call cannot be recalled.

The import uses [AeroAPI's published schema](https://www.flightaware.com/commercial/aeroapi/resources/aeroapi-openapi.yml). Approximately 65% of the initial budget goes to airborne search, with at least one search. Search rotates bounding boxes for the contiguous states, Alaska, Hawaii and several US territories. It uses opaque pagination cursors only on the fixed provider host. The remaining requests fetch flight details by exact FlightAware ID and named route fixes. Extra capacity goes back to search or enrichment when one queue runs dry. An import with one page can supply coordinate routes but cannot make a separate detail request.

Coverage is partial. The state polygon and island masks approximate US geography, omitting offshore controlled sectors and potentially including neighboring locations. There is no guarantee of access to every flight, blocked record, filed plan or schedule. Diverted records with the same ID are deduplicated. Flights without usable position, altitude and speed are excluded. Search pages refer to different observation times. They are simulated from the last reports as a single snapshot, without continually polling the provider. Large imports may contain stale observations and affect browser performance.

**OpenAI** — Open **AI review** with encounters in the current filter. Enter an OpenAI API key or configure `OPENAI_API_KEY`. The optional `OPENAI_MODEL` override defaults to `gpt-4.1-mini` and must support the [Responses API with structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs/). Review runs on demand for up to 20 encounters and can incur two calls. Both agents receive numerical scenario data and short FAA reference summaries. Aircraft identifiers, provider credentials for other services and raw routes are excluded. Requests use `store: false`. The first agent checks candidate losses. The second selects an index into the simulated maneuver set or abstains. The UI renders the instruction from the selected maneuver. Local alerts remain when the AI abstains. Results tied to an outdated scan are discarded. No change takes effect until you apply it.

The browser keeps the entered OpenAI key in memory until cleared or reloaded. The server holds the FlightAware key for the import. The app does not save keys typed in the browser or include credentials in exported runs. Run this on a trusted machine. It is a loopback-only, single-user app without multiuser authentication. Avoid sharing provider data or exports beyond your license.

## Architecture and assumptions

- **server.js** serves the local interface and fixed-host provider requests. **providers.js** normalizes AeroAPI hundreds of feet into feet, pairs alternating coordinates and attaches details, fixes and schedule data. The routing preference is named provider fixes, provider coordinates, uniquely resolved NASR tokens and finally an estimated direct leg to a known destination. With no destination or fixes the model continues on the observed heading. Filed text is retained separately. Airway expansion, procedures and reroutes are incomplete. The first active leg is chosen by proximity.
- **public/engine.js** integrates a spherical point mass in steps up to two seconds. It wind-corrects headings, adds the wind vector, limits turns using a nominal 25° bank and true airspeed, caps acceleration at 0.8 kt/s and vertical rate at 1,800 ft/min. Fixes are linked by great-circle legs with local cubic transitions through each fix. Both sides use a common tangent weighted by the available distance and adjacent turns. The integrator reduces speed around tight corners, limits heading change and rebuilds guidance on vector expiry. An unreachable fix is logged in Flight details and Metrics. A cleared heading may override the route. The cyan path integrates a copy of the selected flight forward. The dashed line uses reconstructed prior geometry and sampled simulation history. A high or unknown endpoint is marked incomplete. This is a simplified arrival model without approach, terrain, taxi or runway protection.
- Fuel flow interpolates a reduced four-dimensional OpenAP 2.4 grid by mass, altitude, true airspeed and vertical rate. Mass decreases with burn. The 28 modeled types use default engines, not observed tail-specific configurations. Unsupported or out-of-grid states have missing fuel coverage. Replay masses come from the previous planner. Other modeled flights start at 83% of maximum takeoff mass with dry mass set to empty mass plus 40% of the empty-to-maximum range. Simulated motion can continue after estimated fuel exhaustion and is flagged. No dispatch or reserve adequacy inference is possible.
- The forecast uses 10-second steps over eight minutes. It intersects relative horizontal motion with the time interval of vertical overlap and checks for lateral distance below 5 NM while vertical separation is below 1,000 ft, or 2,000 ft above FL410. It assumes RVSM and applies a common screen across facilities. This omits many real separation rules. Maneuvers are evaluated individually against nearby traffic and sampled zones, expire after eight minutes and can create later conflicts. Recheck after each change. The model does not guarantee conflict resolution. Realized counts are sampled at integration steps. Region labels are coarse. Center IDs use high-altitude ARTCC polygons, while terminal and tower assignments are heuristic.
- **Analytics** counts distinct aircraft-zone and aircraft-pair events. The ETA forecast uses planned leg speeds plus the current along-track wind. Actual simulated on-time performance includes completed flights with targets, allowing 15 minutes of delay. Live targets use scheduled runway arrival. Replay targets exclude departure delays.
- **agents.js** contains summaries of [FAA JO 7110.65 §2-1-6](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap2_section_1.html), [§4-5-1](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_5.html), [§5-5-4](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_5.html) and [FAA-H-8083-25C](https://www.faa.gov/regulations_policies/handbooks_manuals/aviation/phak) chapters 11, 15 and 16. These summaries are limited teaching context.

## Data and attribution

The original adsb-replay-lab folder was left unchanged. The 183 active November 13 modeled routes derive from its daily scenario and underlying [adsb.lol data](https://www.adsb.lol/docs/open-data/historical) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The derivative replay database is available here under the same license. Flight endpoints and paths are inferred and modeled, not historical filed plans. No exercise aircraft or fictional restriction zones are included.

The replay uses the prior simulator's Oct 29 FAA route graph and a reduced NOAA GFS grid over the US (Nov 12 18Z forecast, 2° samples, four three-hour frames, spatial, height and time interpolation). FlightAware snapshots use nearby [NOAA Aviation Weather Center](https://aviationweather.gov/data/api/) aircraft wind reports no older than two hours relative to the simulation, within 150 NM and 7,000 ft by a combined distance score. Missing coverage uses still air. [FAA TFR](https://tfr.faa.gov/) polygons come from the V_TFR_LOC service and indicate possible horizontal overlaps only. Times, altitude bands, exceptions, NOTAM coverage and current activation are not established. The current feeds can be refreshed and are cached on the server for two minutes. The bundled context sample is dated Dec 17, 2026. See Data sources for collection times.

The Nov 26, 2026 [FAA NASR](https://www.faa.gov/air_traffic/flight_info/aeronav/aero_data/NASR_Subscription/) snapshot includes 71,617 unique fix/navaid identifiers, 17,988 named airway segment records, 19,451 airports and 21 high-altitude center traces. The map draws unambiguous non-gap airway segments. The optional rebuild command is `python3 scripts/extract.py /path/to/adsb-replay-lab /path/to/26_Nov_2026_CSV.zip`. It regenerates the navigation, replay, wind and reduced model files, leaving basemap and context files intact. The supplied model grids derive from [OpenAP](https://github.com/junzis/openap) via the original simulator. Retain the accompanying licenses and source notices.

Basemap geometry comes from [US Atlas](https://github.com/topojson/us-atlas), [World Atlas](https://github.com/topojson/world-atlas) and [Natural Earth](https://www.naturalearthdata.com/). Fonts are Inter and IBM Plex Mono. Interface icons are from Lucide. License files are included in the licenses directory.

## Conflict outcomes

Open **Analytics** or select a measure in **Simulation**. Counts use unique aircraft pairs over one run. The top conflict count is the current forecast. The outcomes panel accumulates detections, resolutions, losses after detection, misses without prior detection and estimates of new AI-induced forecasts. Pairs already in loss when the snapshot opens are recorded separately. A warning stays pending through eight minutes after detection or the latest applied maneuver, and while the pair is still forecast. A clear arrival also closes a warning. Later losses override earlier success. Incomplete trajectories are shown separately. The success rate divides resolved by resolved plus unresolved. It excludes pending cases, misses, initial losses and incomplete cases.

The AI panel limits detection scoring to pairs the detector was asked about and gave a decision on. A reviewed pair that suffers a loss without prior AI confirmation counts as an AI miss. AI resolution rates use pairs with a recommendation actually applied before loss. When an AI maneuver is applied, a parallel copy continues without the command. A new pair first flagged during the intervention counts as AI-introduced if the alternative forecast is clear. The comparison ends after eight minutes or manual replacement. This is an estimate and does not establish causation. See pair history or export JSON for timing and decisions. No AI or FlightAware calls are made automatically.

## Reconstructing the recorded flights

The archive subset in `public/data/observed.json` is derived from [adsb.lol](https://www.adsb.lol/docs/open-data/historical) under ODbL 1.0. Rebuild with `python3 scripts/observed.py /path/to/adsb-replay-lab`. The extractor matches all 183 legs by exact identifier and checks callsign, airport pair, aircraft ICAO address and SHA-256 of the original trace. It uses only observations between the evidenced departure and landing of that leg. It retains 96,810 reports after thinning to approximately five seconds where possible.

The recorded side interpolates on a great circle between reports no more than 120 seconds apart. Speed and ground track come from the reports where possible and otherwise from successive coordinates. No extrapolation is used during longer gaps. The first airborne and last airborne points define visible coverage. Estimated landing times use the midpoint of the transition to ground. At the initial time 176 legs have simultaneous airborne coverage, five are in gaps and two recorded aircraft have landed. The 176 initial samples are interpolated across spans longer than one minute.

Mean gaps use matched positions at the same UTC time. Horizontal distance is in nautical miles. Altitude and speed use mean absolute differences in feet and knots over available samples. Signed detail values are simulation minus recorded. These measure timing and route differences together. Recorded barometric altitudes and simulated altitudes may use different references. Arrival comparisons use simulated arrivals and the actual landing estimate. The simulation does not use the recorded trajectory to plan or resolve conflicts. November restriction data is unavailable. No December notices are applied to this replay.

## Verification

The offline suite exercises date-line motion, simultaneous separation thresholds, fuel interpolation, recorded flight coverage and interpolation, a 24,000-second simulation, US footprint filtering, request budgeting, request failures, wind and restriction parsing, and structured agent output validation. The public FAA and NOAA endpoints were also tested over the network. FlightAware and OpenAI were tested with fixtures only. Account access, actual pricing and end-to-end authenticated behavior remain unverified.
