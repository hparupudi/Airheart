#!/bin/bash
set -eu
p=$(dirname "$0")
graph="$1"
dir="$2"
node --max-old-space-size=7200 "$p/evaluate.mjs" standardized "$graph" "$dir/model.json" "$dir/standardized.json" > "$dir/standardized.log" 2>&1 &
a=$!
node --max-old-space-size=7200 "$p/evaluate.mjs" context "$graph" "$dir/model.json" "$dir/context.json" > "$dir/context.log" 2>&1 &
b=$!
wait "$a"
wait "$b"
