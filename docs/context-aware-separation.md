# Context-aware separation • Atlanta, 13 November 2026 UTC

Research simulator only. These screens cannot establish actual ATC performance or authorize flight operations. JO 7110.65CC effective 24 December 2026 does not control this 13 November replay. The pinned edition remains JO 7110.65BB Change 3 with N JO 7110.803–805.

## Modes

| Mode | Flight rules | Classification | Label |
| --- | --- | --- | --- |
| Historical evidence | Verified records only | Existing `assess()` | Historical |
| Inferred simulation | Persistent priors from type, callsign, altitude and route | Shared `evaluate()` | Simulated |
| Monte Carlo | Seeded persistent draws for low-confidence inferred flights | Distribution across seeds 13, 29, 47, 61, 83 | Simulated |

Historical Conflicts and Analytics counts stay on the verified engine. In inferred and Monte Carlo modes, Conflicts uses the applicable IFR or VFR rule for the occupied airspace class. A modeled conflict is a `MODELED_SHORTFALL`. Advisory, sequencing, no-obligation and modeled-compliant encounters are cleared. Every inferred encounter is either cleared or a modeled loss. Missing telemetry, mixed classes, RVSM, wake category and target resolution are filled with labeled simulated values. No-obligation cases are never reported as verified compliant. Collision risk remains the common 5 NM / 1,000 ft geometric screen.

## Inference assumptions

- Inferred mode retrieves packaged FAA rule cards in `rule-rag.js` and scores IFR against VFR. A hosted LLM is not called: the replay is offline, paid provider calls need consent, and assignments must stay reproducible.
- Every inferred flight receives IFR or VFR. Scheduled airline and cargo types or three-letter callsigns default to IFR and stay IFR unless a verified record says otherwise. Business jets are modeled as IFR.
- Ordinary Class A occupancy requires IFR. A flight that occupies Class A is modeled as IFR; pickup is not inferred as a historical clearance.
- Local light or rotor flights below 10,000 ft are inferred VFR. Other GA below 18,000 ft without an IFR plan is modeled as VFR unless speed is at least 220 kt.
- Squawk 1200 is evidence, not proof. Discrete codes do not establish IFR. The November 13 archive has no squawk, filed plan or labeled flight-rule data, so those features stay missing.
- Scores are uncalibrated research priors. They are not validated probabilities.
- Airport METAR coverage is nine stations. The origin report at path start is recorded when present. A report can screen local visibility and ceiling. It cannot change the inferred rule, establish en-route VMC or authorize IFR cancellation.
- Transitions require an explicit modeled pickup or cancellation, eligibility, and Class A / airline constraints. ADS-B does not create historical clearance events.

## Airspace and services

Published Class B, C and D polygons are used with the replay hours already in `geography.js`. Class A is 18,000 ft MSL through FL600. The national Class E default is 14,500–18,000 ft MSL and above FL600. Below 14,500 ft, outside published B/C/D, inferred lookup assigns a modeled Class E or G from AIM default floors: 700 ft AGL within 10 NM of an airport with approach or tower service, otherwise 1,200 ft AGL. Nearest packaged airport elevation is the AGL proxy because a terrain grid is unavailable. Historical lookup still leaves missing position or altitude UNKNOWN. Inferred mode fills a missing sample from the nearest usable report on that flight, then classifies the filled point. If one aircraft still cannot be classified, the pair uses the classified aircraft. If both remain unclassified, inferred mode uses Class E. Class F is not applicable. Modeled Class E/G is not published chart coverage.

The service matrix distinguishes required separation, target resolution, sequencing, traffic advisories and no pairwise obligation. Class B VFR–VFR and mixed operations use 7-9-4. Turbojet type designators can support the 1.5 NM / 500 ft branch as a modeled type fact. Light-type pairs do not receive unverified target-resolution credit, so 500 ft applies. Unverified Class B weight uses 1.5 NM or 500 ft. Class C mixed operations likewise apply 500 ft without unverified target resolution. Class D/E/G do not inherit Class B/C obligations. Class G IFR has no ATC separation service. Mixed classes use the more restrictive controlling class. Nominal closest approach decides inside or outside the modeled minimum; uncertainty bands do not leave a pair unresolved.

Unknown surveillance keeps 5 NM (10 NM from FL600). Historical RVSM stays unknown when approval is unverified. Inferred RVSM is modeled from type: a listed turbojet is treated as approved, otherwise non-RVSM, so FL290–FL410 uses 1,000 ft or 2,000 ft. Visual and procedural credit require explicit authorization predicates. A visual approach, VMC or runway proximity is not authorization.

Inferred and Monte Carlo modes add a simulated wake overlay. Historical `assess()` still requires a verified wake relationship. The overlay labels leader and follower from track, path type, relative altitude, facility table and the resulting minimum. Terminal Class B/C/D uses TBL 5-5-1, or TBL 5-5-2 only when both aircraft have a modeled arrival on the same runway. Class A/E uses en-route 5-5-4f. CWT categories come from JO 7110.126B TBL A-1, with A320neo and 737 MAX family aliases. Unlisted types receive a modeled weight-class fallback. When the H/I cells differ, the more conservative cell is used. Crossing, opposite, offset beyond 2,500 ft, or a follower outside the vertical wake window does not apply a wake minimum. Missing track, ambiguous leader, or an incomplete category leaves the radar or airspace minimum in place. The overlay is simulated and is not a verified facility assignment.

Unsupported or gapped track intervals are filled from the nearest usable report in inferred and Monte Carlo overlays, then classified under the modeled rules. Historical insufficient-telemetry counts stay unchanged.

## Rule and source coverage

| Topic | Source | Replay status |
| --- | --- | --- |
| Class A 18,000 ft MSL–FL600 | [AIM 3-2-2](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap3_section_2.html), [14 CFR 71.33](https://www.ecfr.gov/current/title-14/chapter-I/subchapter-E/part-71/section-71.33) | National default |
| Class E 14,500–18,000 ft MSL and above FL600 | [AIM 3-2-6](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap3_section_2.html) | National default; lower Class E unpublished |
| Class B/C/D volumes | Packaged Atlanta polygons and hours in `geography.js` | Published for this replay |
| Class E/G below 14,500 ft | AIM 3-2-6 / 3-2-7 | Modeled from default AGL floors and nearest airport elevation |
| Class F | AIM 3-2 | Not applicable in the United States |
| Class A IFR | [14 CFR 91.135](https://www.ecfr.gov/current/title-14/chapter-I/subchapter-F/part-91/section-91.135) | Modeled occupancy constraint |
| VFR weather minima | [14 CFR 91.155](https://www.ecfr.gov/current/title-14/chapter-I/subchapter-F/part-91/section-91.155) | Airport METAR screen only |
| IFR vertical / radar | [JO 7110.65BB 4-5-1, 5-5-4](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_5.html) | Unknown surveillance keeps 5 NM / 10 NM |
| Class B VFR and mixed | [JO 7110.65 7-9-4](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_9.html), N JO 7110.803 | Modeled; weight from type only when listed |
| Class C mixed / VFR | [JO 7110.65 7-8-2, 7-8-3](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_8.html), N JO 7110.803 | Inferred mixed pairs use 500 ft; target resolution is not credited |
| Class D/E VFR | [AIM 3-2-5, 3-2-6](https://www.faa.gov/air_traffic/publications/atpubs/aim_html/chap3_section_2.html) | Sequencing or advisories; no inherited B/C minima |
| Visual separation | [JO 7110.65 7-2-1](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap7_section_2.html), N JO 7110.804 | Requires explicit authorization |
| Procedural same-fix | [JO 7110.65 6-4-2](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap6_section_4.html) | Requires explicit verified predicates |
| RVSM | JO 7110.65 4-5-1 | Historical unknown; inferred models approval from turbojet type |
| Wake | JO 7110.65 5-5-4f–i | Historical unknown; inferred uses a simulated type/track overlay |

JO 7110.65CC effective 24 December 2026 is not used for this 13 November replay. Facility letters of agreement and unpublished reduced minima are unverified and unused.

The solver still uses the conservative planning buffer in `guard.js`. After a candidate clears that buffer, `check-plan.js` re-evaluates the shared modeled rules and rejects a remaining modeled shortfall. Flight-rule assignments are not changed to resolve a conflict.

## Coverage limits

- No Class E/G polygons, terrain grid, squawk, filed rules or synchronized clearances. Modeled Class E/G uses AIM default floors and nearest airport elevation.
- METAR stations: KAVL, KRYY, KATL, KCLT, KFTY, KAGS, KPDK, KCHA, KAUO.
- `tests/lab.test.js` still needs archived `public/data/nasr.json`, which is not packaged.
- Modeled compliant counts are not a real-world safety improvement.

## Conflict definition

The geometric scan still finds every airborne pair inside 5 NM and 1,000 ft. That envelope is wide enough to capture Class B 1.5 NM / 500 ft and Class C 500 ft cases. After the scan, inferred and Monte Carlo modes apply the service matrix:

| Pair and airspace | Modeled result | Default Conflicts list |
| --- | --- | --- |
| IFR–IFR in controlled airspace, inside the applicable minimum | Modeled shortfall | Conflict |
| Class B VFR or mixed, inside 7-9-4 criteria | Modeled shortfall | Conflict |
| Class C mixed, inside 500 ft without credited target resolution | Modeled shortfall | Conflict |
| Class D/E IFR–VFR | Advisory | Cleared |
| Class C/D VFR–VFR | Sequencing | Cleared |
| VFR–VFR in Class E or G, or IFR–IFR in Class G | No obligation | Cleared |
| Pair outside the modeled minimum | Modeled compliant | Cleared |
| Mixed classes, modeled RVSM, wake fallback, or filled telemetry | Cleared or modeled shortfall | Conflict or cleared |

Historical mode still lists every geometric episode.

## November 13 baseline versus upgraded classification

Same tracks, common continuous screen, 30 s gap limit, no evidence records. Hashes match `docs/baseline-separation.json` (`region` `352ef9c0…`, `fleet` `cc481036…`). Historical `assess()` counts are unchanged.

| Side | Raw | Historical indeterminate | Historical insufficient | Rate / 1,000 h |
| --- | ---: | ---: | ---: | ---: |
| ADS-B | 17,491 | 15,625 | 1,866 | 3,092.8 |
| Combined plan | 14,165 | 4,478 | 9,687 | 2,434.7 |

Inferred overlay on those unchanged trajectories. Historical insufficient telemetry is filled from the nearest usable report, then classified. Modeled compliant is not verified compliant. Inferred indeterminate and insufficient counts are 0.

| Side | Advisory | Sequencing | No obligation | Modeled shortfall | Modeled compliant |
| --- | ---: | ---: | ---: | ---: | ---: |
| ADS-B | 1,943 | 594 | 2,311 | 8,166 | 4,477 |
| Combined plan | 1,584 | 506 | 1,858 | 8,055 | 2,162 |

Monte Carlo, seeds 13, 29, 47, 61 and 83. Values are min / median / max, not a selected best run. No Monte Carlo run produced an indeterminate or insufficient inferred class.

| Side | Modeled shortfall | Modeled compliant | Advisory | Sequencing | No obligation |
| --- | --- | --- | --- | --- | --- |
| ADS-B | 8,059 / 8,069 / 8,083 | 4,440 / 4,446 / 4,472 | 1,878 / 1,893 / 1,915 | 704 / 717 / 737 | 2,324 / 2,357 / 2,380 |
| Combined plan | 7,932 / 7,945 / 7,967 | 2,169 / 2,177 / 2,197 | 1,529 / 1,556 / 1,578 | 586 / 603 / 611 | 1,865 / 1,889 / 1,905 |

Historical-to-inferred transitions classify every previously unresolved event. ADS-B indeterminate events move to 1,515 advisory, 390 sequencing, 1,479 no obligation, 7,895 modeled shortfall and 4,346 modeled compliant. ADS-B insufficient events move to 428 advisory, 204 sequencing, 832 no obligation, 271 modeled shortfall and 131 modeled compliant. Combined-plan indeterminate events move to 776 advisory, 243 sequencing, 991 no obligation, 1,386 modeled shortfall and 1,082 modeled compliant. Combined-plan insufficient events move to 808 advisory, 263 sequencing, 867 no obligation, 6,669 modeled shortfall and 1,080 modeled compliant.

Rule-based Conflicts counts on the same inferred overlay. Unresolved is 0. Cleared includes advisory, sequencing, no obligation and modeled compliant.

| Side | Modeled conflicts | Unresolved | Cleared | Geometric encounters |
| --- | ---: | ---: | ---: | ---: |
| ADS-B | 8,166 | 0 | 9,325 | 17,491 |
| Combined plan | 8,055 | 0 | 6,110 | 14,165 |

The upgraded scan took about 74 s for ADS-B and 44 s for the combined plan locally. Inferred overlay was about 1.5 s per side after the scan; five Monte Carlo seeds were about 6–7 s per side. Solver resolution was not re-benchmarked as a matched intervention study. `check-plan.js` still applies the conservative `guard.js` buffer, then rejects a remaining modeled shortfall.

## Reproduction

The unmodified historical baseline is `docs/baseline-separation.json`. Re-run the upgraded classification on the same tracks:

```sh
node --max-old-space-size=6000 scripts/context-benchmark.mjs /tmp/airheart-context
npm test
```
