#!/bin/bash
# From flight-lab with version 1 in ppo/ and version 2 in ppo-v2/.
set -eu
dir=${1:?Provide a fresh working directory}
graph=${2:?Provide the October 29 nasr-graph-2 gzip}
sh ppo/rebuild.sh "$dir"
for i in {9..14}; do
 mode=context
 if ((i%2)); then mode=standardized; fi
 node --max-old-space-size=7200 ppo-v2/expand.mjs "$mode" "$((131125+i))" "$dir/run$i.gz" "$graph"
done
node ppo-v2/combine.mjs "$dir/expanded.json.gz" ppo/encounters.json.gz "$dir"/run{1..14}.gz
