# Airheart PPO v4 · Direct simulator training

**Atlanta Center · November 13, 2026 UTC · offline research**

This run fine-tuned the previous actor against two live Airheart processes. It kept the original case format, input features, actor size, sparse action IDs, abstention option and independent verifier. The results do not establish better generalization. Keep v3 as the baseline.

## Why 75.35% on the synthetic test becomes 30–40% in Airheart

The synthetic score counted 3,014 of 4,000 selected targets after sequential Airheart verification. Each 640-second scene contained five aircraft and four linked target conflicts, with at least one adjustable aircraft and a nonempty menu for every target. The real replay starts with every measured conflict among 13,292 flight segments over a full day.

| Initial population | Conflicts | Both locked | Adjustable without matching menu | Menu without clear hint | Clear hint | Clear hint share | v3 rate among adjustable pairs |
|---|---:|---:|---:|---:|---:|---:|---:|
| Synthetic targets | 4,000 | 0 | 0 | 669 | 3,331 | 83.28% | 75.35% |
| Standardized · High | 2,384 | 588 | 8 | 534 | 1,254 | 52.60% | 51.67% |
| Standardized · ARTCC | 2,308 | 665 | 0 | 409 | 1,234 | 53.47% | 55.57% |
| Context-aware · High | 3,705 | 684 | 6 | 1,324 | 1,691 | 45.64% | 36.38% |
| Context-aware · ARTCC | 3,642 | 770 | 0 | 1,184 | 1,688 | 46.35% | 38.23% |

A clear hint means the initial menu predicted zero remaining pair exposure and no neighbor warning for at least one action. The simulator may still reject it. A conflict without a clear hint can also disappear when another conflict is resolved. These are screening statistics, not a theoretical limit on clearance. The adjustable rate keeps all conflicts with at least one adjustable participant in the denominator, even if no option worked.

Linked synthetic crossings often reward a single edit multiple times. Across the synthetic test, 1,888 accepted edits cleared 3,014 targets, or 1.60 per edit. On the standardized day 793 accepted edits cleared 928 high-altitude episodes, or 1.17 per edit. The context-aware day cleared 1,099 high-altitude episodes with 936 edits, also 1.17 per edit. These are descriptive ratios across different target populations.

One-pass review also leaves stale cases behind. In the context-aware high-altitude queue, v3 had 936 accepted proposals, 38 rejections, 990 abstentions and 1,051 superseded cases. A superseded case may already be resolved, or may involve an aircraft that changed. It cannot safely use the old menu. Those counts describe review decisions, not final conflict outcomes. Closing the gap requires more than reducing the number of rejected proposals.

## Measured comparison

Each arm restores the appropriate full schedule before proposing any PPO edits. The v3 and v4 columns show the fraction of conflicts eliminated by the PPO pass relative to its starting plan. The final column measures the whole pipeline against the initial independent routes. High requires both aircraft above 10,000 ft. ARTCC uses simultaneous modeled ZTL windows. The scopes overlap. Do not sum their counts.

| Profile | PPO pass | Scope | Before PPO | v3 cleared | v4 cleared | Difference | v4 end-to-end |
|---|---|---|---:|---:|---:|---:|---:|
| Standardized | Standalone | High | 2,384 | 928 (38.93%) | 930 (39.01%) | +2 | 39.01% |
| Standardized | Standalone | ARTCC | 2,308 | 913 (39.56%) | 915 (39.64%) | +2 | 39.64% |
| Standardized | After solver | High | 140 | 25 (17.86%) | 25 (17.86%) | +0 | 95.18% |
| Standardized | After solver | ARTCC | 302 | 22 (7.28%) | 22 (7.28%) | +0 | 87.87% |
| Standardized | After solver and Luna | High | 117 | 3 (2.56%) | 3 (2.56%) | +0 | 95.22% |
| Standardized | After solver and Luna | ARTCC | 282 | 3 (1.06%) | 3 (1.06%) | +0 | 87.91% |
| Context-aware | Standalone | High | 3,705 | 1,099 (29.66%) | 1,104 (29.80%) | +5 | 29.80% |
| Context-aware | Standalone | ARTCC | 3,642 | 1,098 (30.15%) | 1,103 (30.29%) | +5 | 30.29% |
| Context-aware | After solver | High | 1,380 | 576 (41.74%) | 579 (41.96%) | +3 | 78.38% |
| Context-aware | After solver | ARTCC | 1,543 | 578 (37.46%) | 581 (37.65%) | +3 | 73.59% |
| Context-aware | After solver and Luna | High | 850 | 222 (26.12%) | 224 (26.35%) | +2 | 83.10% |
| Context-aware | After solver and Luna | ARTCC | 1,012 | 222 (21.94%) | 224 (22.13%) | +2 | 78.36% |

The v4 actor changed 85 of 1,816 standardized and 59 of 3,043 context-aware standalone proposals. Neither run changed which initial menus prompted abstention. It cleared 3,010 of 4,000 original synthetic targets (75.25%) versus 3,014 for v3. This is a regression check. The fine-tuning split did not exclude all sources of the earlier synthetic test. The unchanged full-day runs are also within-date comparisons. The same source traffic contributes to the perturbed scenarios. No independent day was available in the supplied Center study.

Every new full-day pass rechecked proposals against the current fleet and rescanned both floors. There were no added or worsened episodes from the PPO pass in the measured scopes under the active profile. Both after-solver queues matched the archived Luna bindings. No provider was called. These checks apply to the research simulation only.

## Training details

- Starting policy was the v3 actor with 63,649 parameters, 182 state features and 17 features per option. The critic was initialized afresh. Actor and critic use PyTorch. The simulation and deployment scorer use Node.
- The two full-fleet simulations started with original routes and the archived separation evidence. Seeded, candidate-valid timing, speed and altitude changes perturbed 2,334 standardized and 2,345 context-aware segments. These intentionally create new training conditions. All other traffic, including locked segments, remained in the reservation index.
- Both scenarios excluded 1,248 archived Luna review airframes as perturbation and decision subjects. A target needed an observable trajectory change. Of 770 eligible packets, 618 were training cases and 141 were validation cases. Eleven were dropped because they shared a segment with validation. Validation targets occur at or after 19:12 UTC. This partition separates subject segment IDs, not all airframe identities or background traffic.
- Cases sharing a segment form connected groups. Groups are capped at 16 decisions per episode by splitting longer queues. The trainer draws groups with replacement. There were 11,600 sampled training episodes, including 8,763 singletons, and 16,225 active decisions across 60 updates. These are repeated interactions, not 16,225 unique cases.
- Policy proposals use frozen initial menus, matching the one-pass evaluator. The simulator performs fresh verification and commits accepted paths and reservations before subsequent decisions. It rolls back each group on completion. During training a time/space overlap filter narrows only the continuous guard loop and explicitly includes every edited flight. The reservation index retains all flights. All 87 periodic checks against the unfiltered verifier agreed. Evaluation runs without this filter.
- Reward counts reductions in all-altitude episodes overlapping eligible high or Center tasks for the changed segment, including side effects beyond the group. It subtracts small normalized maneuver and delay costs. Rejections earn −1, abstentions zero. Superseded slots are skipped. Validation counts these scoped clearances and breaks ties with fewer rejections. Only the full replay measures final high and ARTCC rates.
- Each update draws at least 144 slots per profile. PPO uses four optimization epochs, minibatches of 128, learning rate 0.00042, clip 0.15, discount 0.99, GAE λ 0.95 and entropy weight 0.02. Validation at update zero and every five updates produced 74 clearance credits and zero rejections throughout. The first trained checkpoint, update 5, won the tie. The unmodified replay did not select the checkpoint.
- Export checks found identical greedy actions for JavaScript and PyTorch on all 770 cases, with maximum absolute logit difference below 0.000005. Hardware and library differences can affect future runs.

## Run the experiment

Open **Airheart_live_PPO.ipynb** and supply **../ppo-v3/airheart-replay.zip**. The notebook embeds the prior weights and training scripts. It supports CUDA for neural training when available. Airheart runs on CPU. The supplied model was trained locally on CPU. Running the training cells again locally with the portable replay ZIP reproduced identical weights and training results. The full-day runs used the checkout. Cloud hosting and CUDA hardware were not tested. Use a high-memory runtime for the two simultaneous Airheart processes. The notebook requires no paid model calls or credentials. Review the archive before uploading to an external runtime.

For a local run, keep ppo-v3 and ppo-v4 beside each other in the Airheart root. Use Python with PyTorch, Node 22 or newer, and the graph.gz file in the replay ZIP. The commands below use a fresh output directory. The optional --train-only flag skips the six full-day tests.

```sh
python3 ppo-v4/direct.py new-live-run /path/to/graph.gz
python3 ppo-v4/verify.py new-live-run
python3 ppo-v3/audit.py ppo-v4/model.json
node ppo-v4/diagnose.mjs
```

For a standalone audit without retraining, extract training-trace.zip in an empty directory and pass that directory to verify.py. The trace contains encoded simulation observations and the actor interactions. The last two commands audit the supplied checkpoint. The notebook packages the selected actor and training report with the optional replay report. The baseline application and default resolver are unchanged. The most useful next experiment would compare both actors with identical fresh-menu review passes for superseded cases, then evaluate on a separately dated schedule. That would distinguish extra planning effort from a change in policy quality.

Source data derive from the adsb.lol archive under ODbL 1.0, FAA NASR, Airheart's ARTCC corpus, OurAirports, © OpenStreetMap contributors and OpenAP. See the included notices.
