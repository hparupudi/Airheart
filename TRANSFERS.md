# Flight Lab transfer replay

Start Airheart with `npm start` and open [ATC Instructions](http://127.0.0.1:8787/#atc). The Atlanta replay runs locally without a provider key. The optional national map and navigation files can be absent. A missing base map is labeled in the map legend.

## Follow a flight

**All instructions** shows handoffs, simulated ATC and pilot messages, guidance, operational notes and review records together. **Coordination only** narrows the same history. A flight with only coordination still appears in the default log. The **Transfer exercise** is the separate fictional EX1 scenario described in the [offline research replay](docs/atc-replay.md).

Search by callsign for every matching segment. Use **Filter ATC** in the inspector to follow a single segment. The main list shows the newest messages first through the current UTC time. **Full day** includes later entries. Choose **Flight log** for the segment in chronological order. Selecting a row pauses the replay and seeks to the event. The selected flight's radio and control positions always follow the playhead.

- **Current plan** follows the plan shown on the map, including loaded review changes. Schedule entries remain labeled as plan records. Paired decisions are searchable under either flight.
- **Archived replay** follows the earlier simulated paths in the transfer update and retains their route guidance. Both sources share UTC. Changing the log source leaves the map on the current plan.

Try ATN3408. Its current plan crosses ZTL SW → SE → NE. In the archive it crosses ZTL SW → NW → NE. The archived segment has 20 entries, comprising 10 radio messages, seven coordination records and three guidance notes. At 11:13:20 UTC the aircraft has checked in with NW while SW still has control.

## What is simulated

The transfer ledger uses sampled trajectories, approximate terminal coverage and four synthetic center quadrants. It interpolates changes between samples with different jurisdictions. It can miss a transition entirely between samples. Each exchange starts up to 45 seconds before the crossing using the precomputed path. Initiation and acceptance precede the contact instruction, readback, pilot check-in and acknowledgement. Radio changes at check-in and control changes at completion. With less than eight seconds available, the log flags the exchange as incomplete and retains the previous controller. Breaks in coverage do not imply acceptance.

These are retrospective simulations. Names, numeric frequencies and transmissions are illustrative. There is no actual audio or operational authorization. Recorded background tracks have no verified controller history. The causal exercise continues to require its own evidence. The precomputed archive restores older solver paths under their original geographic assignment rules. New retrospective checks use transfer state.

For supported archived instructions, the radio formatter uses recorded runway identifiers, taxi routes and maneuver details. An altitude derived from a change is rounded to the nearest 100 feet. Missing details, advisories and review records remain labeled. Readbacks depend on available track time.

Run `npm test` and `node scripts/check-transfers.mjs` for offline verification. The optional browser checks in `scripts/smoke.cjs` use a local static build on port 48631 and Playwright.

## Atlanta geography for November 13

The browser and offline replay loaders call `useAtlantaAirspace(airports)` for the November 13, 2026 UTC dataset. This enables location-based facility estimates for partial tracks. Scripts loading the raw region directly can use the same call before building transfer ledgers. Explicit scenario windows and the causal ledger retain precedence. Restoring the precomputed hybrid solver uses its original baseline assignment function.

The [FAA NASR cycle effective October 29, 2026](https://www.faa.gov/air_traffic/flight_info/aeronav/Aero_Data/NASR_Subscription/2026-10-29/) supplies the [Class Airspace polygons](https://nfdc.faa.gov/webContent/28DaySub/2026-10-29/class_airspace_shape_files.zip) and [ATC facility data](https://nfdc.faa.gov/webContent/28DaySub/extra/29_Oct_2026_ATC_CSV.zip). To regenerate the small regional module with Python and Shapely 2, run `python3 scripts/atlanta-airspace.py atc.zip class.zip` with those two local archives in ATC then polygon order. The script checks the input hashes and uses only the matching regional features. It simplifies polygon coordinates by 0.00005 degrees and converts the selected schedules to UTC for this specific Thursday evening and Friday. Regenerate and review the hour conversions for any other date.

Class B, C and D boundaries describe airspace classes. Actual controller delegation, facility combinations, temporary changes, NOTAMs and pilot clearances remain unknown. The simulation uses published vertical limits and surface areas as constraints. A low B/C core uses the existing 5 NM and 2,500 ft above field tower gate. A D surface area uses its published ceiling. Elevated B/C shelves can suggest approach service. Ground control requires a linked airport. The replay checks nominal facility hours, including selected airport-specific exceptions, without confirming live availability.

When the endpoints lack applicable approach coverage, the retrospective replay can associate a provider with a volume sampled on the same unbroken simulated track. The existing 45 NM and 16,000 ft limits still apply to that estimate. This can use later samples and is excluded from causal decisions. A short exchange remains incomplete. Crossing an airspace boundary alone cannot commit a handoff.

Facility attribution is separate from the saved planner and the continuous separation benchmark. The latter retains its original linked-airport criteria and thresholds. A change in facility labels cannot demonstrate that a conflict has been resolved.
