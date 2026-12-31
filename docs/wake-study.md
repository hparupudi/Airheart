# Atlanta Center wake and RVSM replay

This offline experiment uses the November 13, 2026 UTC Airheart replay. The deterministic en route solver starts from the archived fleet and terminal schedule. Its candidate paths and final audit use the same separation policy. No provider call, learned policy or saved Luna maneuver is used. This experiment leaves the published dashboard results and historical evidence gates intact.

## Reproduce

Run from the flight-lab root with Node 22 or later. Set STUDY to the supplied wake-rvsm output directory, PREVIOUS to the prior RVSM-only output directory, GRAPH to the October 29 nasr-graph-2 gzip and VISITS to the November 13 visits.json. Use a fresh destination to keep the original results.

```sh
node --max-old-space-size=7800 scripts/wake-study.mjs "$STUDY/profiles.json" "$GRAPH" "$VISITS" "$STUDY/repeat"
node --max-old-space-size=6400 scripts/audit-wake.mjs "$STUDY/profiles.json" "$PREVIOUS" "$STUDY/repeat"
npm test
```

To verify only the supplied results, use run in place of repeat in the audit command. The audit regenerates its CSV and JSON outputs. It needs the prior new-paths.json.gz and new-solve.json. The audit compares path hashes and recalculates the initial, scheduled and final conflicts under each policy in a fresh process. It uses chronological full-fleet scans separate from the optimizer's reservation index. Both use Airheart's pair geometry. The independence is at the scan and path reconstruction level.

The supplied profiles already contain the evidence required for the run. To rebuild them from the original dated trace files, pre-replay NAARMO workbook directory and the previous classifications.json and sources.json, use the following command. The optional type index rebuild requires PyMuPDF and the hash-pinned FAA order.

```sh
python3 scripts/prepare-wake.py "$TRACES" "$BOOKS" "$PREVIOUS" "$STUDY/rebuilt-profiles.json"
python3 scripts/index-wake.py "$ORDER_PDF"
```

## Rules and limitations

- [FAA Order JO 7360.1K, Appendix A](https://www.faa.gov/documentLibrary/media/Order/FAA_Order_JO_7360.1K_Aircraft_Type_Designators.pdf) supplies the versioned type table. The index keeps FAA weight, ICAO wake category, consolidated wake category, annotated designator and PDF page separate. A registration candidate requires one trace address and one pre-replay type and serial combination. This establishes a possible type only. Missing, ambiguous and generic records remain unresolved. Neither a matched registration nor a category establishes flight-specific authorization.
- The prior [NAARMO listing](https://www.faa.gov/air_traffic/separation_standards/naarmo/rvsm_approvals) policy is unchanged. When both aircraft are between FL290 and FL410 inclusive, two positive matches allow 1,000 ft in this model. Otherwise it uses 2,000 ft in that band. Above FL410 the model uses 2,000 ft. Below the band it uses 1,000 ft. Treating unknown status conservatively and including domestic Section 9 monitoring matches are study assumptions. See the [FAA vertical rule](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap4_section_5.html).
- For [FAA en route wake spacing](https://www.faa.gov/air_traffic/publications/atpubs/atc_html/chap5_section_5.html), the policy takes the larger of 5 NM and the applicable wake minimum. It searches beyond 5 NM and recomputes each candidate against the current committed paths, including locked neighbors. No reduced radar spacing is credited. A missing class keeps the 5 NM baseline with unresolved coverage. It does not imply wake clearance.
- On each linear overlap of at most 10 seconds, the modeled relationship uses aligned courses within 45 degrees, positive along-track order on the mean course, and a corridor within 2,500 ft of the leader's projected course. The follower must be level or less than 1,000 ft below, narrowed to 500 ft for a small aircraft behind a B757. Entry, exit, overtaking, altitude and speed crossings split the interval. The detector intersects horizontal and vertical shortfalls in time. Speed uses interpolated path knots as a proxy. A low Super with missing speed uses the wider modeled branch. The 45-degree choice is a modeling convention.
- Distances are modeled from interpolated barometric tracks. The study does not establish historical wake presence, ATC service, actual approach clearance, runway threshold timing, or a transported wake behind a turning aircraft. The existing airport schedule stays locked. Runway and other time-based procedures are outside the en route comparison. The result is for simulation research.
- ARTCC episodes require simultaneous modeled Atlanta Center ownership. The high-altitude scan requires both aircraft strictly above 10,000 ft and uses the existing 90-second episode merge. The scopes overlap. Net reduction equals the initial count minus the final count divided by the initial count. Episode matching consumes each overlapping same-pair episode once. New and worsened counts should always be read alongside the net reduction.
- In new-solve.json, wakePairs counts distinct ordered segment pairs by raw wake minimum in the scanner's broad search area. The same pair can appear across stages and checks. These counts include geometry checks outside actual conflicts. They are neither violations nor flight clearances.
