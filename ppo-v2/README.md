# Airheart PPO · Does a larger model resolve more conflicts?

**November 13, 2026 UTC · Atlanta Center simulation**  
The selected actor has 32,289 parameters, up from 8,305. Its highest-reward choice accuracy rose from 96% to 98% on the original test and tied the previous policy on unseen aircraft. The three corrected choices reduced disruption, with no extra accepted actions on either test. Across the four standalone simulation comparisons the largest absolute change was 0.17 percentage points. There is no consistent conflict resolution gain to justify replacing the original model.

## Full-day conflict resolution rate

Each policy starts with the same independent routes, the same 4,152 adjustable segments and the same locked traffic. The resolution rate is the net reduction in episodes divided by the starting count. A positive difference means the larger policy cleared more episodes. High requires both aircraft above 10,000 ft. ARTCC uses simultaneous modeled ZTL control windows. The scopes overlap and cannot be added.

| Profile | Scope | Initial | Original PPO cleared | Larger PPO cleared | Difference | Larger PPO remaining |
|---|---|---:|---:|---:|---:|---:|
| Standardized | High | 2,384 | 866 (36.33%) | 866 (36.33%) | +0 | 1,518 |
| Standardized | ARTCC | 2,308 | 847 (36.70%) | 851 (36.87%) | +4 | 1,457 |
| Context-aware | High | 3,705 | 1,049 (28.31%) | 1,043 (28.15%) | -6 | 2,662 |
| Context-aware | ARTCC | 3,642 | 1,047 (28.75%) | 1,042 (28.61%) | -5 | 2,600 |

## Additional review stages

These are remaining episodes. Lower is better. The solver has a broader planning role including airport planning and multiple optimization passes. The PPO review has one pass through a bounded maneuver menu. The after-solver runs match the exact archived Luna packet bindings. For the last two columns, a fresh PPO pass reviewed the trajectories after both solver and Luna. Extra passes can resolve cases superseded earlier.

| Profile | Scope | Solver | Solver + original PPO | Solver + larger PPO | Solver + Luna | Both + original PPO | Both + larger PPO |
|---|---|---:|---:|---:|---:|---:|---:|
| Standardized | High | 140 | 115 | 115 | 117 | 114 | 114 |
| Standardized | ARTCC | 302 | 280 | 280 | 282 | 279 | 279 |
| Context-aware | High | 1,380 | 829 | 828 | 850 | 632 | 632 |
| Context-aware | ARTCC | 1,543 | 991 | 990 | 1,012 | 794 | 794 |

### What PPO cleared after each upstream plan

The denominator here is the remaining episode count just before the PPO pass. Both actors saw the same frozen solver cases. Only 1 of 61 choices changed on the standardized solver schedule and 9 of 1,200 changed on the context-aware schedule. In the context-aware run, the verifier accepted 535 proposals from the larger model and 534 from the original. The larger model also had six rejected proposals versus five previously.

| Profile | Scope | Original PPO after solver | Larger PPO after solver | Original PPO after Luna | Larger PPO after Luna |
|---|---|---:|---:|---:|---:|
| Standardized | High | 25 / 140 (17.86%) | 25 / 140 (17.86%) | 3 / 117 (2.56%) | 3 / 117 (2.56%) |
| Standardized | ARTCC | 22 / 302 (7.28%) | 22 / 302 (7.28%) | 3 / 282 (1.06%) | 3 / 282 (1.06%) |
| Context-aware | High | 551 / 1,380 (39.93%) | 552 / 1,380 (40.00%) | 218 / 850 (25.65%) | 218 / 850 (25.65%) |
| Context-aware | ARTCC | 552 / 1,543 (35.77%) | 553 / 1,543 (35.84%) | 218 / 1,012 (21.54%) | 218 / 1,012 (21.54%) |

The final independent and post-Luna input packets had zero exact matches in the filtered training set. Accepted PPO edits caused no new or worsened episodes in either measured scope under the active profile. The verifier can reject unsafe proposals before committing them. Edits change later reservations, so one accepted action can clear several episodes or supersede later cases.

| Profile | Larger PPO pass | Menu cases | Accepted | Rejected | Abstained or superseded |
|---|---|---:|---:|---:|---:|
| Standardized | Independent | 1,816 | 810 | 20 | 986 |
| Standardized | After solver | 61 | 24 | 0 | 37 |
| Standardized | After Luna | 37 | 3 | 0 | 34 |
| Context-aware | Independent | 3,043 | 957 | 27 | 2,059 |
| Context-aware | After solver | 1,200 | 535 | 6 | 659 |
| Context-aware | After Luna | 670 | 212 | 3 | 455 |

## Accuracy and generalization

| Test | Original PPO | Larger PPO | Accepted by each | Rejected by each | Abstained by each |
|---|---:|---:|---:|---:|---:|
| Fixed original | 144/150 (96.0%) | 147/150 (98.0%) | 97 | 0 | 53 |
| Previously unseen aircraft | 106/111 (95.5%) | 106/111 (95.5%) | 58 | 1 | 52 |

On the fixed test both policies resolved all 97 cases with a verifier-approved option. On the new test both resolved 58 of 62 such cases. Choosing the first clear hint alone resolved 59 on that test. The larger model corrected three choices on the original test, with zero regressions, and no changes in optimality on the new test. With these small, related samples, this is weak evidence for a general improvement.

## Eight training runs

Each row reports the selected update for one run. Validation reward selected the 96 × 128 wide model at update 83 with seed 131126. The alternative settings received the same expanded training data. The cost setting used a higher disruption penalty only when training.

| Configuration | Actor widths | Learning rate | Clip | Seed | Update | Validation reward | Original test | Unseen test |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| data only | 32 × 48 | 0.002 | 0.2 | 131126 | 25 | 0.649388 | 145/150 | 107/111 |
| wide | 96 × 128 | 0.002 | 0.2 | 131126 | 83 | 0.649417 | 147/150 | 106/111 |
| tuned | 96 × 128 | 0.00085 | 0.15 | 131126 | 88 | 0.649388 | 145/150 | 107/111 |
| cost | 128 × 160 | 0.0007 | 0.15 | 131126 | 40 | 0.649388 | 144/150 | 107/111 |
| data only | 32 × 48 | 0.002 | 0.2 | 20261113 | 36 | 0.649388 | 144/150 | 106/111 |
| wide | 96 × 128 | 0.002 | 0.2 | 20261113 | 22 | 0.649388 | 145/150 | 107/111 |
| tuned | 96 × 128 | 0.00085 | 0.15 | 20261113 | 84 | 0.649388 | 145/150 | 107/111 |
| cost | 128 × 160 | 0.0007 | 0.15 | 20261113 | 43 | 0.649388 | 144/150 | 107/111 |

Two seeds give a limited view of run-to-run variability. The small control retrains the original architecture on the expanded dataset. Its two runs scored 145/150 and 144/150 on the fixed test. The selected architecture scored 147/150 and 145/150. Both architectures scored 106/111 and 107/111 across their two seeds on the unseen-aircraft test. Accuracy improvements varied by seed, and the validation reward differences were small. Full hyperparameters, per-run results and the isolated oracle scores are in training.json. The fleet scans, decision counts and input checks are in replay.json.

## Reproduce the experiment

1. Open **Airheart_PPO_v2.ipynb** in Colab and run all cells. The dataset and original actor are embedded. The notebook writes **larger.json** and **training.json**. The bundled versions are from the completed local CPU run. PyTorch versions and devices can produce different checkpoints.
2. Extract **ppo-v2/** inside the Airheart checkout. Keep the existing **ppo/** folder to reproduce the first eight training variants. To use a fresh export, copy your JSON into ppo-v2 under a new name and substitute its filename in the commands.
3. With Node 22 or later, run the commands below from the checkout root. GRAPH must point to the October 29, 2026 nasr-graph-2 gzip used for the original simulation. The local November 13 v4 study checkpoints are required. Choose new result filenames for each run.

```sh
node ppo-v2/accuracy.mjs
node ppo-v2/check.mjs ppo-v2/larger.json ppo-v2/encounters.json.gz
for mode in standardized context
do
  node --max-old-space-size=7200 ppo-v2/stages.mjs "$mode" independent ppo-v2/larger.json "$mode-independent.json" "$GRAPH"
  node --max-old-space-size=7200 ppo-v2/evaluate.mjs "$mode" ppo-v2/larger.json "$mode-solver.json"
  node --max-old-space-size=7200 ppo-v2/stages.mjs "$mode" stacked ppo-v2/larger.json "$mode-stacked.json"
done
```

To rebuild the expanded dataset from the checkout, run `bash ppo-v2/regenerate.sh fresh-directory "$GRAPH"`. This is optional for training. The script uses existing Airheart simulator modules, the original ppo folder and the NASR graph. No paid provider calls are made. Airheart revision 9b36ffd0b952a733c5a052b3833c8b361130e03f was used for this experiment.

## Data and evaluation details

The original eight variants perturb scheduled traffic. The six additional ones perturb the independent starting routes using bounded changes to departure timing, speed or altitude. Each variant retains the day’s fixed traffic and the terminal lock mask. Every example includes an edited subject. The published Luna review subjects are excluded from the synthetic decision pairs. The original 150-case test was held fixed. The first pass included repeated inputs from the independent replay, so its weights were discarded. A stricter filter excluded 464 training and 32 validation cases for which every available aircraft time and horizontal position could match the unmodified independent paths, even if the menu or altitude changed. Both test splits were unchanged. The full experiment was rerun with the same model settings and selection rule. Duplicate packets, added cases involving old validation or test subjects, and cases connecting a held-out group to a training subject were excluded. The full 2,544 cases contain 48,548 candidate maneuver trials plus abstentions.

The simulator computes the menu and checks each candidate independently. During generation of the six new variants only, a spatial prefilter narrows the continuous guard loop to tracks that can overlap the candidate. It uses complete segment bounding boxes per minute with 0.4° padding and falls back for invalid bounds. The reservation scans retain all traffic. Every fortieth case was also checked against the unfiltered verifier, including every action and the rejection reason. Full-day evaluation always runs the original verifier with the entire fleet and commits accepted edits sequentially.

The actor receives the same state, separation evidence, retrieval topic indicators and sparse menu format as before. The experiment uses one-step masked PPO. The evaluation reward is 0 for abstaining, −1 for rejection and 1 minus the original time and maneuver costs for acceptance. In the cost experiment only, the training penalty is scaled by 2.5. Accuracy counts actions tied for the highest available reward within 0.000001. A correct abstention counts toward accuracy. A case with no acceptable maneuver cannot be resolved by this policy.

Each checkpoint maximizes mean validation reward on the remaining 138 original validation cases plus 43 fresh tuning cases. Among the three larger configurations, the highest two-seed mean validation reward chooses the configuration. The better validation seed of that configuration supplies the export. Neither test set nor the full-day results select the weights. The small control also uses this extended validation procedure. The original model was selected on the original validation split alone.

The 111 new test cases come from 39 pairs involving 59 previously unseen aircraft. All 111 are high-altitude and 92 also qualify as ZTL ARTCC. This test does not measure transfer to ARTCC-only cases. Repeated pairs and the shared date limit statistical independence. The full-day replay contains traffic related to training even when exact decision packets differ. These results do not establish transfer to other dates or operational performance.

The synthetic database derives from the [adsb.lol archive](https://github.com/adsblol/globe_history_2026) and Airheart simulation under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Sources include FAA NASR and Airheart’s ARTCC corpus, OurAirports, © OpenStreetMap contributors and OpenAP. See the included notices. Offline research simulation only.
