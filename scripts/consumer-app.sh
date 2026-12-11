#!/usr/bin/env bash
# The app from the packed package (TBP-741): packs bridge-react, installs the tarball into a small Vite + React app on
# React 18 or 19, builds it, starts it next to a fake Bridge and runs a short browser smoke test against it (Chromium).
#
#   scripts/consumer-app.sh 18                     React 18 (the oldest supported major)
#   scripts/consumer-app.sh 19                     React 19 (the newest)
#
# FIXTURE=<dir>          the app to install into (default .github/fixtures/react-app)
# SMOKE_CONFIG=<file>    the Playwright config of its smoke test (default <fixture>/smoke/playwright.config.ts)
# PACKED=<tgz>           use this tarball instead of packing (CI packs once and passes it)
# BRIDGE_AUTH_CORE=<spec> install this auth-core (an npm spec or file:/path.tgz), for an auth-core not published yet
# REACT_APP_WORKDIR=<dir> keep the app there (to look at it after a failure)
# APP_PORT, FAKE_BRIDGE_PORT  the ports (default 4173, 4799)
#
# React has no server side of its own, so there is no app-key start check here (bridge-nextjs has one).
set -euo pipefail

REACT="${1:?usage: scripts/consumer-app.sh <18|19>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FIXTURE="$(cd "${FIXTURE:-$ROOT/.github/fixtures/react-app}" && pwd)"
SMOKE_CONFIG="${SMOKE_CONFIG:-$FIXTURE/smoke/playwright.config.ts}"
APP_PORT="${APP_PORT:-4173}"
FAKE_BRIDGE_PORT="${FAKE_BRIDGE_PORT:-4799}"
export APP_PORT FAKE_BRIDGE_PORT VITE_FAKE_BRIDGE_PORT="$FAKE_BRIDGE_PORT"

case "$REACT" in
  18) DEPS=(react@^18 react-dom@^18 @types/react@^18 @types/react-dom@^18 react-router@^7 vite@^6 @vitejs/plugin-react@^4 typescript@^5) ;;
  19) DEPS=(react@^19 react-dom@^19 @types/react@^19 @types/react-dom@^19 react-router@^7 vite@^7 @vitejs/plugin-react@^5 typescript@^5) ;;
  *) echo "React $REACT is not a supported major (18 or 19)" >&2; exit 2 ;;
esac

# The guard first: a file with merge-conflict markers fails here, before anything is built.
bash "$ROOT/scripts/check-conflict-markers.sh"

if [ -z "${PACKED:-}" ]; then
  echo "==> pack bridge-react"
  (cd "$ROOT" && bun install && bun run package)
  PACKED="$(ls -t "$ROOT"/nebulr-group-bridge-react-*.tgz | head -1)"
fi
PACKED="$(cd "$(dirname "$PACKED")" && pwd)/$(basename "$PACKED")"

WORK="${REACT_APP_WORKDIR:-$(mktemp -d)}"
pids=()
cleanup() { for p in ${pids[@]+"${pids[@]}"}; do kill "$p" 2>/dev/null || true; done; [ -n "${REACT_APP_WORKDIR:-}" ] || rm -rf "$WORK"; }
trap cleanup EXIT
mkdir -p "$WORK"
tar --exclude=node_modules --exclude=dist -cf - -C "$FIXTURE" . | tar -xf - -C "$WORK"
cd "$WORK"

echo "==> React $REACT: install the packed package (${DEPS[*]})"
npm install --no-audit --no-fund "${DEPS[@]}"
npm install --no-audit --no-fund "$PACKED" ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"}
node -e 'const v=require("react/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected React ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`React ${v}`)' "$REACT"

echo "==> React $REACT: type check and build"
npm run build

echo "==> React $REACT: start the app and the fake Bridge"
node fake-bridge.mjs & pids+=($!)
npx vite preview --host 127.0.0.1 --port "$APP_PORT" --strictPort & pids+=($!)
for url in "http://127.0.0.1:$FAKE_BRIDGE_PORT/identity-access/apps/app-test/.well-known/openid-configuration" "http://127.0.0.1:$APP_PORT/"; do
  for _ in $(seq 1 60); do curl -fs -o /dev/null "$url" && break; sleep 0.5; done
  curl -fsS -o /dev/null "$url" || { echo "did not start: $url" >&2; exit 1; }
done

echo "==> React $REACT: smoke test"
cd "$ROOT"
APP_URL="http://127.0.0.1:$APP_PORT" bunx playwright test --config "$SMOKE_CONFIG"
echo "==> React $REACT: the app from the packed package OK"
