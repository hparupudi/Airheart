#!/bin/zsh
cd "${0:A:h}"
export PATH="/usr/local/bin:/opt/homebrew/bin:$PATH"
url="http://127.0.0.1:${PORT:-8787}"
if curl -fsS "$url/api/status" -H "Origin: $url" -H 'Content-Type: application/json' --data '{}' 2>/dev/null | grep -q '"aero":'; then
  open "$url"
  exit 0
fi
if ! command -v node >/dev/null; then
  echo "Please install Node.js 22 or later and try again."
  exit 1
fi
node server.js &
pid=$!
trap 'kill "$pid" 2>/dev/null' EXIT
for attempt in {1..50}; do
  if ! kill -0 "$pid" 2>/dev/null; then
    echo "Server exited. Check whether the port is already in use."
    exit 1
  fi
  if curl -fsS "$url/" 2>/dev/null | grep -q 'Flight Lab'; then
    open "$url/"
    break
  fi
  sleep 0.2
done
echo "Keep this window open during the simulation. Press Ctrl+C to stop."
wait "$pid"
