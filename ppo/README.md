# Airheart PPO for Atlanta Center

The November 13, 2026 UTC simulation supplies the traffic, menu generator, separation policies and verifier. This package adds an offline review arm to the Center study. It leaves the deterministic schedule, Luna checkpoints and dashboard intact. Use for research simulation only.

## Train in Colab

1. Upload **Airheart_PPO.ipynb** to Colab and select **Runtime → Run all**. A CPU runtime is sufficient. The data is embedded and its SHA-256 is checked.
2. Save **airheart-ppo.json** in **flight-lab/ppo/**. The bundled **reference.json** is an independently runnable example trained with the notebook on CPU.
3. Run the commands below from the Airheart root. Use a new filename for each report. Replace reference.json with airheart-ppo.json to score a new model.

```sh
node ppo/check.mjs ppo/reference.json ppo/encounters.json.gz
node --max-old-space-size=7200 ppo/evaluate.mjs standardized ppo/reference.json ppo-new-standardized.json
node --max-old-space-size=7200 ppo/evaluate.mjs context ppo/reference.json ppo-new-context.json
```

Node 22 or later is required. The evaluator uses your local data/center-20261113-v4/ study snapshots and reports. Those private checkpoints are excluded from the training bundle. To run the extracted folder elsewhere on the same machine, set AIRHEART_ROOT to the checkout and adjust the paths above. No provider request or API key is involved.

## What the counts mean

The two scopes overlap. High requires both aircraft strictly above 10,000 ft and uses the study’s 90-second merge rule. ZTL ARTCC uses continuous conflict intervals within simultaneous modeled control windows. The initial column starts from independent routes. The solver column includes airport planning and the deterministic en-route optimizer. Each review arm starts from that same solver schedule. A single accepted revision can remove more than one episode. Locked traffic remains in the totals.

| Profile | Scope | Initial | Solver | Solver + Luna | Solver + PPO |
|---|---|---:|---:|---:|---:|
| Standardized | Above 10,000 ft | 2,384 | 140 | 117 | 115 |
| Standardized | ZTL ARTCC | 2,308 | 302 | 282 | 280 |
| Context-aware | Above 10,000 ft | 3,705 | 1,380 | 850 | 829 |
| Context-aware | ZTL ARTCC | 3,642 | 1,543 | 1,012 | 991 |

Lower counts mean fewer remaining simulated episodes. These results use the bundled CPU checkpoint at update 43. The proposal counts below use the same ordered cases and input hashes as the archived Luna runs.

| Profile | Arm | Accepted | Rejected | Skipped |
|---|---|---:|---:|---:|
| Standardized | Luna | 22 | 15 | 24 |
| Standardized | PPO | 24 | 0 | 37 |
| Context-aware | Luna | 508 | 183 | 509 |
| Context-aware | PPO | 534 | 5 | 661 |

Both audit runs recorded zero new or worsened episodes in either scope after the PPO stage. The context-aware verifier rejected five proposals for new conflicts before commit. Skips include both abstentions and superseded cases.

For the held-out synthetic decisions, the reference policy had 97 acceptances, 53 abstentions and no rejections on 150 cases. Choosing the first clear hint produced the same counts. The policy’s mean reward was 0.61474, compared with 0.60803 for that simple rule and 0.61576 for the isolated verifier oracle. The small reward gain reflects the disruption penalties. See **benchmark.json** for cross-scores, net changes and audit identifiers.

## How the dataset was generated

The file **encounters.json.gz** contains a single gzip-compressed JSON document with meta, library and cases. Each of eight runs starts from the same 13,292-segment scheduled day. The first two vary tapered slowdowns. The other six also try bounded release shifts and temporary altitude steps. Each edit passes Airheart’s profile and timing constraints. Edits deliberately change encounter geometry before review. Fixed and terminal-reserved paths stay locked. All aircraft in either archived Luna decision queue are excluded from synthetic pairs, even when their other flight segments occur later in the day. They can still contribute as background traffic.

The generator runs both scope scans and both verifier floors, constructs the same bounded menus and calls the unchanged verifier independently for every option against that run’s schedule. At least one subject was perturbed in every retained case. Identical packets are deduplicated. All encounters connected by a shared aircraft address go to the same split across variants and profiles. The grouping numbers are local pseudonyms.

| Split | Encounters | High | ARTCC | Both | Standardized | Context | Maneuver trials |
|---|---:|---:|---:|---:|---:|---:|---:|
| Train | 949 | 925 | 894 | 870 | 316 | 633 | 19,894 |
| Validation | 150 | 135 | 143 | 128 | 55 | 95 | 3,161 |
| Test | 150 | 141 | 136 | 127 | 56 | 94 | 2,730 |
| **All** | **1,249** | **1,201** | **1,173** | **1,125** | **427** | **822** | **25,785** |

The retained cases span 865 aircraft and 620 unordered pairs. There are 76 high-only, 48 Center-only and 1,125 overlapping cases. Each case also has one abstention. Of the simulated options, 8,942 are altitude steps, 8,614 pace changes, 5,196 local timing changes, 2,186 release shifts and 847 temporary cruise altitude changes. In 240 cases at least one state sample is missing. The dataset preserves these gaps.

The network takes only the precomputed **obs.state** and **obs.actions**. The same JavaScript encoder builds those vectors at inference. It accepts the bulk Center packet from scripts/fleet-packet.js or an individual case in Luna’s serialized format. The raw **packet** preserves fixed flags, five nullable samples per aircraft, separation limits and metadata, sparse menus and optional ARTCC facts with references to **library**. Retrieval topics are categorical features. The actor does not read free text or full unrounded flight plans. The deterministic solver and verifier retain access to the full reservation index and trajectories.

Each **obs.choices** array starts with −1 and maps each neural slot to the original option ID. The **outcomes** array records the ID, status and reason in that order for each slot. Only the environment reads the selected reward in a PPO rollout. Split, edits, high, artcc and groups are metadata. The implicit one-step horizon matches the independent cases sent to Luna. The critic predicts immediate return and the actor scores a shared representation of each legal option, with padding masked out. The reward discourages rejection and favors accepted edits with small end-time and maneuver changes. The full-day evaluator handles interactions between decisions.

The synthetic test split measures one-step decision quality on unseen subjects. Menu exposure and risk hints already encode substantial solver work. The notebook therefore compares against the first clear hint and a verifier oracle. The full-day study separately checks the binding of the original Luna inputs, applies proposals in scenario order, skips superseded cases, rescans both floors, checks both target scopes for regressions and cross-scores under the other profile. A failed audit stops the run. All data comes from one modeled day, so the results cannot establish transfer to new dates, regions or operations.

## Use the policy in another offline review

```js
import {createPolicy} from './ppo/policy.mjs'
import {readFileSync} from 'node:fs'
const actor = createPolicy(JSON.parse(readFileSync('ppo/reference.json', 'utf8')))
// Inside the Center bulk review loop, with a frozen packet and its own event
const reply = actor.propose(identity(e), item)
// Pass reply to the existing verify function after the stale-case check.
```

Use the bulk menu with the corresponding reservation index. The small interactive review has a different menu and different indices. Never apply an ID from one to the other. Review **evaluate.mjs** for the complete verification, commit and rescan sequence.

## Rebuild from the checkout

Run `sh ppo/rebuild.sh ppo-rebuilt` from the root with a new destination. The runs use seeds 131126–131133, alternating standardized and context. The script writes the eight intermediate runs and the combined dataset. To experiment with different runs, call simulate.mjs with profile, integer seed and output file, then assemble.mjs with a destination and the input files. In the notebook’s integrity-check cell, load the new bytes and update the expected hash. Keep the same encoder for export and inference.

The original checkout was at 9b36ffd0b952a733c5a052b3833c8b361130e03f. See docs/center-study.md and ZTL.md for the simulation assumptions. The synthetic database is offered under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) and derives from the [adsb.lol archive](https://github.com/adsblol/globe_history_2026) through Airheart’s modeled replay. Sources include FAA NASR, the Airheart FAA ARTCC corpus, OurAirports, © OpenStreetMap contributors and OpenAP. See the included license notices. The packaged data has no API keys, private provider requests, callsigns or transponder addresses.
