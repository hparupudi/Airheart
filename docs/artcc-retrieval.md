# Atlanta Center procedure retrieval

This is a dated research simulation. A citation cannot establish surveillance availability, aircraft eligibility, coordination, a facility agreement or operational safety.

## Scope

The dedicated Center index in manuals/artcc.json.gz contains 76 selected passages across two date profiles. The November 13 replay can use 38. Each carries its source, topic, paragraph, clause and first and last PDF pages. The index excludes terminal-only material, courses and airport procedures. The older collection remains available to the other roles and for archived citations.

Before December 24, 2026 the replay pairs JO 7110.65BB Change 3 with JO 7210.3EE Change 3. It includes the general advisory excerpt from notice 802 and the mixed-flight provision of 803 from its effective date. On December 24 the corrected CC and FF editions replace those sources. Other notices and local agreements are outside this selected ZTL corpus. Missing passages do not trigger a fallback to a different edition. Coverage is partial.

The Center controller and fleet adapters select clauses using simultaneous states, vertical trend, relative track, transfer hints, failed trials and available maneuver types. The separation assessment records absent evidence. Similar tracks are a cue to consider compression and wake. An ERAM reference is conditional. Reduced separation is separate from ordinary ERAM minima. Only the independent verifier can apply a proposal.

The loopback manual search uses the scoped index. Archived IDs still resolve. The browser flags modeled Center pairs and the server supplies all FAA text. The CLI shares duplicate passages across each group and associates them with cases by ID. Fleet IDs in the paired report record retrieval, not model citations.

## Rebuild

The offline runtime requires Node 22 or later. Only rebuilding this index requires Python and PyMuPDF. Use the four FAA URLs and SHA-256 pins in [the manifest](../manuals/artcc-sources.json) for EE, FF, 802 and 803. Save them as ee.pdf, ff.pdf, 802.pdf and 803.pdf in one directory. The builder reads the existing manuals/orders.json.gz for BB and CC. See scripts/order_index.py for their original rebuild.

    python3 scripts/index-artcc.py /path/to/pdfs
    npm test

## How revisions are checked

The second benchmark version adds signed altitude adjustments of 1,000 to 4,000 ft and local speed adjustments that move passage times by 15, 30 or 45 seconds in either direction. The affected profile vertices stay within the modeled 10,000–41,000 ft range. Both families leave the lateral path intact, preserve entry and exit states and rejoin the original schedule. An altitude offset ramps at up to 20 ft/s relative to the original profile. A smooth time change adjusts the modeled speeds. The existing acceleration, bank, total vertical rate, segment, timing and same-aircraft checks still apply. Fixed traffic and flights with terminal reservations remain locked. This is a simulation without aircraft-specific clearance or performance approval.

The CLI pre-screens options against the pair and reservations. Up to 32 retain their original option IDs after sorting. The model can abstain or select one ID. A predicted zero exposure with no risk flag is a hint only. The verifier reconstructs the option, rescreens against the current schedule, including earlier accepted edits, and checks the planning buffer continuously. Initial plan checks still use the absolute guard.

For a revision, each remaining episode must match a single earlier episode for the same pair, within the earlier interval. A new, shifted, split, longer, closer or higher-tier episode fails the check. The target must clear. Unchanged or improved unrelated episodes may remain. Comparisons use the existing small numerical tolerances for closest distances, duration and times. Archived events with identical rounded endpoints can match the same instant. The paired benchmark additionally checks full-day rescans at both archived floors, the strict altitude threshold and the continuous ZTL windows. Results measure simulated proximity, not FAA compliance.

## Compare Luna with and without retrieval

    node --max-old-space-size=7200 scripts/artcc-benchmark.js --plan
    node --max-old-space-size=7200 scripts/artcc-benchmark.js --mock
    node --max-old-space-size=7200 scripts/artcc-benchmark.js --audit

Plan and mock are offline. Audit requires completed local checkpoints and a report. Only the following paired command makes billable calls. It has no dollar limit.

    node --max-old-space-size=7200 scripts/artcc-benchmark.js --execute

Each arm starts at the same deterministic schedule. Eligibility is the union of all-altitude menu cases overlapping a strict above-10,000-ft or continuous ZTL conflict for that pair. Non-Center decisions are reused. Fixed and scheduled flights stay in the totals. Counts come from full rescans after verification. The strict altitude scan uses the first double above 10,000 ft with the replay's 90-second merge rule. ZTL uses the dashboard's continuous conflict intervals with both flights inside modeled control windows. The populations overlap. The historical report has different inputs and is for reference only.

The private directory data/artcc-paired-20261113-v2/ stores the binding, numeric group checkpoints and report. Resume the same command after a quota denial. Completed groups are reused. Uncertain delivery blocks automatic repeats. Allocation is conservative accounting. The experiment does not replace the saved replay.

For the earlier full fleet snapshot, use scripts/luna-fleet.js with --artcc and one of --plan, --mock, --audit or --execute. The last is billable without a dollar limit and uses data/fleet-luna-20261113-artcc-v2/. Omitting --artcc retains the historical CLI, ledger and original audit format.

The previous paired experiment can be reproduced separately from its original v1 checkpoints with the following offline command.

    node --max-old-space-size=7200 scripts/artcc-benchmark.js --audit-v1
