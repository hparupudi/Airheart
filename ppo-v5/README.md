# Airheart · Sector multi-agent PPO

**November 13, 2026 UTC · Atlanta Center · offline simulation**

V4 remains the stronger standalone resolver on the original day. The sector experiment implements coordinated rolling control and should stay an experimental arm. These results measure a change in the whole controller, including its observations, action set and timing. They cannot isolate the effect of using multiple agents.

## Standalone comparison

The numerator is the net reduction in conflict episodes after an independent rescan. The denominator includes fixed-only encounters. High altitude requires both aircraft strictly above 10,000 ft. ARTCC uses overlapping modeled ZTL control windows. The two scopes overlap and must be read separately.

| Profile | Scope | Initial | PPO v4 cleared | Sector PPO cleared | Difference in pp | Sector remaining |
|---|---|---:|---:|---:|---:|---:|
| Standardized | High altitude | 2,384 | 930 (39.01%) | 473 (19.84%) | -19.17 | 1,911 |
| Standardized | ARTCC | 2,308 | 915 (39.64%) | 474 (20.54%) | -19.11 | 1,834 |
| Context-aware | High altitude | 3,705 | 1,104 (29.80%) | 519 (14.01%) | -15.79 | 3,186 |
| Context-aware | ARTCC | 3,642 | 1,103 (30.29%) | 519 (14.25%) | -16.04 | 3,123 |

The reference comes from the completed v4 standalone runs in ../ppo-v4/replay.json. The evaluator asserts identical schedule, route graph, starting counts and eligibility. The replay restores 4,152 adjustable segments, 3,537 terminal-scheduled segments and 5,603 fixed background segments. No terminal or background path may change. This experiment retains the locks and excludes upstream solver and Luna passes.

## Controller activity

| Profile | Clock ticks | Joint decisions | Issued | Accepted | Both moved | Across desks | Segments changed |
|---|---:|---:|---:|---:|---:|---:|---:|
| Standardized | 5,760 | 1,950 | 1,240 | 438 | 113 | 230 | 484 |
| Context-aware | 5,760 | 7,513 | 5,865 | 444 | 154 | 272 | 534 |

Each row describes one full day. A single pair may trigger multiple decisions. Both moved and across desks are overlapping subsets of accepted joint commands. A cross-desk command can involve two controllers in the same geographic jurisdiction. Commands, maneuver parameters, desk workloads, handoffs and counts by outcome are in standardized.json and context.json. These logs are generated offline and do not alter the application's default controller.

### What blocked execution

The following counts are proposals, so the same encounter can occur repeatedly. In the context-aware run, 3,293 of 5,865 issued proposals failed the fleet comparison. Another 1,161 had no matching actual target within the forecast window. The 5.35 NM / 1,100 ft forecast-buffer check for joint maneuver clearance is narrower vertically than the context-aware 2,000 ft trigger. Passing that local screen does not guarantee success under the final profile. A controlled ablation would be needed to quantify how much of the gap this explains.

| Outcome | Standardized | Context-aware |
|---|---:|---:|
| Hold before issuance | 0 | 18 |
| Forecast or coordination veto before issuance | 710 | 1,630 |
| Readback or recheck failed | 165 | 821 |
| Profile constraint failed | 50 | 126 |
| No matching target | 502 | 1,161 |
| Fleet comparison failed | 84 | 3,293 |
| Continuous neighbor guard failed | 1 | 20 |
| Accepted | 438 | 444 |

The 438 standardized grants contained 254 altitude, 262 heading, 24 speed and 11 sequencing maneuvers. The 444 context-aware grants contained 401 altitude, 161 heading, 23 speed and 13 sequencing maneuvers. The final scans found no new or worsened episodes on either profile at either audit floor or in the two comparison scopes. This does not establish real-world safety.

## Architecture

- **Simulation.** The adapter uses Airheart's ControlLoop in monitor mode for sensor history, sector assignment, desk capacity and handoffs. The learned policy replaces its deterministic order selection. Every 15 seconds all active desks receive updated tracks. An idle desk holds. The actor runs on eligible projected threats. It does not sample a discretionary maneuver for every desk at every tick.
- **Threats.** A swept-envelope scan covers cross-boundary traffic with a 600-second projection. The controller considers a predicted entry 75–255 seconds away when both tracks have two steady intervals and are at least 8,500 ft. The trigger uses 5 NM and a 1,000 ft standardized or 2,000 ft context vertical screen. The Center evaluator uses the original profile-specific rules. These are research choices, not operational separation guidance.
- **Local inputs.** The 224 inputs include ownship and encounter geometry, current peer, up to 14 other assigned tracks and six nearby tracks from other desks. Nearby tracks are ranked by scaled relative position within overlapping horizontal forecast envelopes. The same peer may also occupy a traffic slot. Each candidate supplies 16 action features. The actor never receives actual future route vertices, conflict records, central workload counters or outcomes.
- **Joint choice.** The eligible lead chooses first. The second owner sees that proposal and chooses a compatible response. Both owners use a shared feed-forward policy. Same-desk pairs use the policy twice. The action space includes hold, altitude, heading, speed and sequencing changes generated by Airheart's RadarDesk. A projected clearance mask removes predicted conflicts with third parties and filters incompatible joint actions. Both aircraft can maneuver together. Orders must pass current, peer and downstream desk checks and survive a fresh readback after 15 seconds.
- **Execution.** Airheart's controlledWorld renders the pilot response and rejoin. The next observation samples the modified trajectory. The adapter blocks another change on the same aircraft until 60 seconds after the maneuver. It uses a frozen nominal maneuver until rejoin and does not implement the deterministic controller's optional early recovery. The policy has no v4 full-route menu, release shifts or ability to retime a whole flight.
- **Offline checks.** The commit layer sees the simulation plan. It requires an existing overlapping target, tests candidate profiles, stages all changed tracks in the reservation index and compares old and new episodes at both floors and with the continuous guard. Both edits are reverted if the proposal fails. The moving pair is checked together in the index, with guardRevision checking other flights. Training prefilters neighbors conservatively and includes all changed tracks. Full-day testing uses the unfiltered neighbor loop. This is an offline planning experiment with access to future paths in the verifier. It cannot establish causal operational performance.

## Learning and validation

The shared actor uses two 48-unit hidden layers. A separate centralized critic uses both local states and four simulation workload counts. The optimizer clips the joint probability ratio using the sum of the two conditional log probabilities. Both decisions share a reward. Advantages use the initiating desk's following interaction within the window, with discounting by elapsed 15-second ticks. Multiple interactions for the same desk on one tick are separated by a minimum discount step.

The main reward is twice the net count of eliminated all-altitude episodes, capped at three episodes, less 0.025 per changed aircraft. This training reward differs from the final two scope metrics. Hold costs 0.01. Failed readbacks cost 0.02, vetoes 0.018 and other failures 0.01–0.04. Successful proposals receive credit at readback, after the fleet check. Each later tick sees accepted changes.

Two persistent simulator processes used independent perturbations of 4,035 standardized and 4,057 context-aware segments. Both used the full background population. The actor was trained from scratch on 32 shuffled half-hour intervals from 04:00 to 20:00 UTC per profile. Each interval begins with fresh desk state and the perturbed routes. The two profiles together produced **5,938 joint decisions across 7,680 ticks**. There were 460 accepted joint commands, including 114 that moved both participants and 257 involving different desks. One batch contained fewer than two decisions, leaving 31 optimizer updates with four PPO epochs each. Other settings were minibatch 128, learning rate 0.0015, clipping 0.18, entropy 0.012, discount 0.99 and GAE lambda 0.92.

The 21:00–21:30 UTC interval on the perturbed schedules selected the policy after training window 24 by summed greedy reward. The original unperturbed full-day results were computed after freezing the actor. The date, routes and many aircraft are shared. There was one training seed and no independently dated holdout. This comparison does not establish generalization beyond November 13.

## Rescan checks

All denotes all airborne altitudes. Inclusive uses the benchmark's 10,000-ft guard floor. New and worsened episodes are derived using Airheart's pair-and-interval matching rules. A change in counts alone can hide regressions.

| Profile | Scope | Before | After | New | Worsened |
|---|---|---:|---:|---:|---:|
| Standardized | high | 2,384 | 1,911 | 0 | 0 |
| Standardized | artcc | 2,308 | 1,834 | 0 | 0 |
| Standardized | all | 19,653 | 19,179 | 0 | 0 |
| Standardized | inclusive | 2,386 | 1,913 | 0 | 0 |
| Context-aware | high | 3,705 | 3,186 | 0 | 0 |
| Context-aware | artcc | 3,642 | 3,123 | 0 | 0 |
| Context-aware | all | 20,974 | 20,455 | 0 | 0 |
| Context-aware | inclusive | 3,707 | 3,188 | 0 | 0 |

## Run locally or in Colab

Open Airheart_sector_PPO.ipynb and provide **../ppo-v3/airheart-replay.zip**. The notebook contains the sector implementation and v4 reference metrics. Use a high-memory runtime. The two simulator workers run on CPU. PyTorch uses CUDA if available. The supplied experiment used local CPU PyTorch. Running the notebook training cells with the portable replay package on CPU reproduced the selected weights byte for byte. Full-day evaluations ran against the checkout. CUDA and hosted Colab were not tested. The notebook runs the two evaluation profiles sequentially to conserve RAM. Node 22 or newer is required, and the notebook uses npx to fetch Node 22 when needed.

The checkout used Airheart revision 9b36ffd0b952a733c5a052b3833c8b361130e03f, with ppo-v4 and ppo-v5 beside each other. Use the graph.gz file in the supplied replay archive. From the project root, with PyTorch available and a fresh output folder, run these commands.

```sh
node --test ppo-v5/sector.test.mjs
python3 ppo-v5/train.py /path/to/graph.gz new-sector-run
bash ppo-v5/replay.sh /path/to/graph.gz new-sector-run
python3 ppo-v5/report.py new-sector-run
```

The shell script evaluates the two profiles in parallel. To audit the bundled results without retraining, run the report script on a copy of the result directory. The report verifies totals, model hashes, capacity limits, readback timing, cooldown, joint command ownership and the absence of overlapping commands. The JS action log probabilities were compared against PyTorch before each optimization step.

The underlying simulator data derive from adsb.lol under ODbL 1.0, FAA NASR and the Airheart ARTCC corpus, OurAirports, © OpenStreetMap contributors and OpenAP. See the included license files. Offline research use only.
