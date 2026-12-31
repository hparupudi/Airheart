#!/bin/bash
set -eu
p=$(dirname "$0")
mkdir "$1"
node --max-old-space-size=7200 "$p/live.mjs" standardized 240401 "$1" "$2" > "$1/standardized.log" 2>&1 &
pid=$!
node --max-old-space-size=7200 "$p/live.mjs" context 240402 "$1" "$2" > "$1/context.log" 2>&1 &
other=$!
wait "$pid"
wait "$other"
