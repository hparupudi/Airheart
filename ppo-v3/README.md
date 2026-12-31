# Airheart multi-step PPO

**November 13, 2026 UTC · Atlanta Center · offline research simulation**

The larger four-step policy cleared 62 additional conflicts in each standardized scope and 56 in each context-aware scope when run alone. The improvement after solver plus Luna was smaller, with zero extra conflicts cleared in the standardized replay and four per scope in the context-aware replay. High and ARTCC overlap. Never sum these counts.

## Train and compare in Colab

1. Open `Airheart_PPO_v3.ipynb` in a fresh Colab GPU runtime. Upload `encounters.bin.gz` when prompted or place it in the working directory first. The training file is about 52 MiB. The raw JSONL file is optional.
2. Run all cells. The notebook prints the CUDA device or CPU fallback, checks the input hash, trains on the selected device, freezes the best validation checkpoint and reports synthetic test clearance.
3. For full-day comparisons, upload `airheart-replay.zip` (about 139 MiB) when prompted. It contains an offline subset of the local Airheart checkout, archived simulation inputs and the route graph. Only upload it to a runtime where you want those files processed. Set RUN_REPLAY to False for training alone, or select particular profiles and stages in the notebook. Replay uses CPU and can take several minutes per arm. With Node below 22, the notebook uses npx to fetch Node 22. It never calls Luna.
4. Save `Airheart_PPO_run.zip` from the last cell. It includes model.json, training.json and, if enabled, replay reports and rates.json. The export contains the actor only. Keep the original encoder with the weights.

The supplied run used local CPU PyTorch. A clean second notebook run reproduced exactly the weights and training report. CUDA and Colab hosting were unavailable for direct testing. Hardware and library differences may change the checkpoint. The six full-day arms used the local checkout. The portable package was also checked by reproducing the standardized after-solver decisions, restoring independent routes and checking the two Luna archive counts.

## Full-day Airheart results

Each independent arm restored the original routes with 4,152 adjustable segments, 3,537 terminal locks and 5,603 other fixed segments. Rate is the net reduction in distinct conflict episodes divided by the initial count. High requires both aircraft strictly above 10,000 ft. ARTCC uses simultaneous modeled ZTL windows. The two separation profiles are alternative scoring models.

| Profile | Scope | Initial | Previous standalone PPO | Multi-step standalone PPO | Change in percentage points |
|---|---|---:|---:|---:|---:|
| Standardized | High | 2,384 | 866 (36.33%) | 928 (38.93%) | +2.60 |
| Standardized | ARTCC | 2,308 | 851 (36.87%) | 913 (39.56%) | +2.69 |
| Context-aware | High | 3,705 | 1,043 (28.15%) | 1,099 (29.66%) | +1.51 |
| Context-aware | ARTCC | 3,642 | 1,042 (28.61%) | 1,098 (30.15%) | +1.54 |

### Remaining conflicts after each stage

Lower is better. Solver and Luna use the archived plans. The previous actor is PPO v2. The final column uses the initial full-day count as denominator.

| Profile | Scope | Solver | Solver + v2 | Solver + v3 | Solver + Luna | Both + v2 | Both + v3 | Both + v3 resolved |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| Standardized | High | 140 | 115 | 115 | 117 | 114 | 114 | 95.22% |
| Standardized | ARTCC | 302 | 280 | 280 | 282 | 279 | 279 | 87.91% |
| Context-aware | High | 1,380 | 828 | 804 | 850 | 632 | 628 | 83.05% |
| Context-aware | ARTCC | 1,543 | 990 | 965 | 1,012 | 794 | 790 | 78.31% |

### Incremental contribution of v3

Each denominator is the count immediately before the PPO pass.

| Profile | Scope | After solver | After solver and Luna |
|---|---|---:|---:|
| Standardized | High | 25 / 140 (17.86%) | 3 / 117 (2.56%) |
| Standardized | ARTCC | 22 / 302 (7.28%) | 3 / 282 (1.06%) |
| Context-aware | High | 576 / 1,380 (41.74%) | 222 / 850 (26.12%) |
| Context-aware | ARTCC | 578 / 1,543 (37.46%) | 222 / 1,012 (21.94%) |

The after-solver evaluation matched the original Luna packet bindings for all 61 standardized and 1,200 context-aware cases. The stacked arm rebuilds a new queue after restoring Luna's accepted edits. Each PPO arm uses one frozen review queue and sequentially verifies proposals against current traffic. A committed edit can supersede future decisions and clear multiple episodes. All six PPO passes had zero new or worsened episodes in either measured scope under their active profile, and the fleet audits at both floors passed. This applies to the incremental PPO passes. Upstream solver plan changes can introduce new episodes.

The new actor had fewer accepted standalone edits but cleared more conflicts. The standardized run accepted 793 and rejected 27 proposals versus 810 and 20 for v2. The context-aware run accepted 936 and rejected 38 versus 957 and 27. Rejections do not change the simulation. Full rates, outcome counts and audit data are in replay.json, with prior starting counts in baseline.json.

## Data and method

Seven worker processes generated 108 deterministic shards of 250 episodes. The generator filtered November 13 independent-route encounters, excluded 1,248 aircraft identifiers in the archived Luna review and assigned aircraft to disjoint source pools before synthesis. Each 640-second window combines five aircraft using sampled locations, speeds, headings, vertical trends and types. A seeded generator varies the crossing geometry, UTC, adjustability and timing. It retains four different eligible conflict pairs per window. Both profiles have equal representation. The training set contains 95,448 high and 89,075 ARTCC packets, of which 84,523 meet both criteria. Training involved 2,066,273 candidate checks and 3,103,419 pairwise edit checks.

| Split | Source pairs | Source aircraft | Windows | Distinct packets |
|---|---:|---:|---:|---:|
| Train | 613 | 763 | 25,000 | 100,000 |
| Validation | 57 | 91 | 1,000 | 4,000 |
| Test | 52 | 82 | 1,000 | 4,000 |

The raw cases use the same anonymous Luna case format, sparse menu IDs, rounded five-sample states, separation facts and ARTCC passage IDs. The policy encodes numeric fields and topic indicators. Raw identifiers, transition outcomes and future cases are never policy inputs. The inference API is `createPolicy(model).propose(caseId, item)`, returning `{caseId, choice}` with −1 for abstention. Airheart retains the final verifier. This is an offline comparison layer and does not change the running application or its default resolver.

The notebook trains a feed-forward actor with widths 160 and 192 (63,649 parameters versus 32,289 for v2), plus a separate critic. Each of four complete shuffled training passes collects new on-policy actions in batches of 250 windows, with three PPO optimization epochs per batch, minibatches of up to 500 live decisions, clipping 0.15, learning rate 0.0008, discount 0.99 and GAE λ 0.95. There are 400 rollout updates. Validation clearance, with mean return breaking ties, selected update 350. The actor only sees the current packet. Multi-step credit comes from the changing queue and discounted future rewards. A skipped slot is excluded from optimization and consumes no decision time.

For fast device-side rollouts, the simulator precomputes each action's single-edit result, cleared targets, superseded slots and pairwise guard conflicts with later edits. Rewards count newly cleared targets once, subtract size and time costs for accepted edits, charge one point for rejection and give zero for abstention. The approximation cannot reopen a rejected maneuver or model every cumulative effect. All original targets remain in the clearance denominator, including superseded ones.

### Held-out synthetic test

| Evaluation on the same 4,000 targets | Cleared | Rate |
|---|---:|---:|
| v2 with sequential Airheart verification | 2,653 | 66.33% |
| v3 with cached transitions in the notebook | 2,996 | 74.90% |
| v3 with sequential Airheart verification | 3,014 | 75.35% |

The sequential audit regenerated and hash-matched all 4,000 test cases and reran the verifier after each accepted edit. The aggregate difference from the cached approximation was 18 cases (0.45 percentage points). See test-replay.json. Clearance is distinct from action classification accuracy. Test aircraft isolation applies to the v3 synthetic splits. The older policy used its own training split. Synthetic traffic repeats source templates, lacks full-day neighbors and uses the context fallback where evidence is unavailable. The real replay shares the training date. Neither evaluation establishes transfer to other days or operational safety. The experiment changed the dataset, model size and learning method together, so it cannot isolate their individual effects.

## Local reproduction

Airheart revision 9b36ffd0b952a733c5a052b3833c8b361130e03f, Node 22+ and Python 3.9+ are used for generation and replay. The notebook also needs NumPy and PyTorch. Run from the Airheart root with ppo-v3 as a subdirectory, or set AIRHEART_ROOT to that root. Use fresh result paths. GRAPH points to the October 29, 2026 NASR graph included as graph.gz in the replay ZIP.

```sh
node ppo-v3/check.mjs
python3 ppo-v3/generate.py new-data --workers 7
python3 ppo-v3/audit.py --cache new-data/shards/seeds.gz ppo-v2/larger.json ppo-v3/model.json
for profile in standardized context
do
  node --max-old-space-size=7200 ppo-v3/stages.mjs "$profile" independent ppo-v3/model.json "$profile-independent.json" "$GRAPH"
  node --max-old-space-size=7200 ppo-v3/evaluate.mjs "$profile" ppo-v3/model.json "$profile-solver.json"
  node --max-old-space-size=7200 ppo-v3/stages.mjs "$profile" stacked ppo-v3/model.json "$profile-stacked.json"
done
```

The notebook pins the exact supplied gzip hashes. For regenerated archives use the new manifest and ZIP digest after checking provenance. The binary is a concatenated gzip stream in train, validation, test order. Each packet has 974 little-endian 32-bit words, consisting of 182 float features, 33 × 17 option floats and 33 × 7 signed integers. Each transition contains the sparse choice ID (−2 padding, −1 abstain), resolution bit mask (−1 rejection), supersession mask and four future incompatibility masks. Slot zero is abstention. The JSONL contains one four-packet episode per line in the same order. check.mjs verifies all features and menu indices plus 12 PyTorch/JavaScript parity cases. The largest observed logit error was 0.00000262 and all twelve selected choices matched.

The synthetic database derives from the [adsb.lol archive](https://github.com/adsblol/globe_history_2026) under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Sources include FAA NASR and Airheart’s ARTCC corpus, OurAirports, © OpenStreetMap contributors and OpenAP. See the license files.
