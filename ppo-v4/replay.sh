#!/bin/bash
# Run one profile in its own process group. Supply the current training run and graph.
set -eu
p=$(dirname "$0")
mode=$1
run=$2
weights="$run/model.json"
node --max-old-space-size=7200 "$p/stages.mjs" "$mode" independent "$weights" "$run/$mode-independent.json" "$3" > "$run/$mode-independent.log" 2>&1
node --max-old-space-size=7200 "$p/evaluate.mjs" "$mode" "$weights" "$run/$mode-solver.json" > "$run/$mode-solver.log" 2>&1
node --max-old-space-size=7200 "$p/stages.mjs" "$mode" stacked "$weights" "$run/$mode-stacked.json" > "$run/$mode-stacked.log" 2>&1
