#!/bin/sh
# Run from the checkout root. Use a fresh folder so the reference set remains intact.
set -eu
dir=${1:?Supply a new output directory}
mkdir "$dir"
for i in 1 2 3 4 5 6 7 8
do
  mode=context
  if [ $((i % 2)) -eq 1 ]; then mode=standardized; fi
  node --max-old-space-size=7200 ppo/simulate.mjs "$mode" "$((131125+i))" "$dir/run$i.gz"
done
node ppo/assemble.mjs "$dir/encounters.json.gz" "$dir"/run*.gz
