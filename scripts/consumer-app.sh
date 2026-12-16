#!/usr/bin/env bash
# The app from the packed package (TBP-741, TBP-1341): makes a fresh app with Vite's own starter
# (`npm create vite -- --template react-ts`) on React 18 or 19, installs the packed bridge-react into it, adds only what
# the package's README tells a developer to add (plus the smoke test's own page), type-checks and builds it with the
# starter's own build, starts it next to a fake Bridge and runs a short browser smoke test against it (Chromium).
# Whatever the starter turns on stays on.
#
#   scripts/consumer-app.sh 18                     React 18 (the oldest supported major): create-vite 5, the last to make it
#   scripts/consumer-app.sh 19                     React 19 (the newest): create-vite 9
#
# FIXTURE=<dir>          the files copied over the starter's app (default .github/fixtures/react-app)
# SMOKE_CONFIG=<file>    the Playwright config of its smoke test (default <fixture>/smoke/playwright.config.ts)
# PACKED=<tgz>           use this tarball instead of packing (CI packs once and passes it)
# BRIDGE_AUTH_CORE=<spec> install this auth-core (an npm spec or file:/path.tgz), for an auth-core not published yet
# REACT_APP_WORKDIR=<dir> keep the app there (to look at it after a failure)
# CREATE_VITE_VERSION=<spec> run this create-vite instead of the pinned one (to try a new starter)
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
export APP_PORT FAKE_BRIDGE_PORT

# The starter, pinned to the version that makes each React major (create-vite 9 makes React 19; 5 was the last on 18).
case "$REACT" in
  18) CREATE_VITE="${CREATE_VITE_VERSION:-5}" ;;
  19) CREATE_VITE="${CREATE_VITE_VERSION:-9}" ;;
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
APP="$WORK/app"

# The starter, as a developer runs it (no prompts), then its own install. Both fetch from npm, so a failure is tried
# once more: a network hiccup does not block a release, a starter that is really broken still fails.
create_app() {
  rm -rf "$APP"
  (cd "$WORK" && npm create -y "vite@$CREATE_VITE" app -- --template react-ts --no-interactive --no-immediate < /dev/null) &&
    (cd "$APP" && npm install --no-audit --no-fund)
}
echo "==> React $REACT: create the app with create-vite@$CREATE_VITE"
if ! create_app; then
  echo "==> create-vite failed; trying once more in 15 s" >&2
  sleep 15
  create_app
fi
cd "$APP"
node -e 'const v=require("react/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`create-vite made React ${v}, expected ${process.argv[1]}`); process.exit(1); } console.log(`the starter made React ${v}`)' "$REACT"

# What the README tells a developer to add, and the smoke test's own page, over the starter's app. Nothing of the
# starter's own setup (package.json, index.html, tsconfig files, vite.config.ts) is replaced.
tar --exclude=node_modules --exclude=smoke --exclude=README.md -cf - -C "$FIXTURE" . | tar -xf - -C "$APP"
# The README's one .env line: the issuer, here the fake Bridge's.
echo "VITE_BRIDGE_ISSUER=http://localhost:$FAKE_BRIDGE_PORT/identity-access/apps/app-test" >> .env

echo "==> React $REACT: install the packed package, and React Router as the README's example uses it"
npm install --no-audit --no-fund "$PACKED" react-router@^7 ${BRIDGE_AUTH_CORE:+"@nebulr-group/bridge-auth-core@$BRIDGE_AUTH_CORE"}
node -e 'const v=require("react/package.json").version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected React ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`React ${v}`)' "$REACT"

echo "==> React $REACT: type check and build (the starter's own npm run build)"
npm run build

echo "==> React $REACT: start the app and the fake Bridge"
node fake-bridge.mjs & pids+=($!)
./node_modules/.bin/vite preview --host 127.0.0.1 --port "$APP_PORT" --strictPort & pids+=($!)
for url in "http://127.0.0.1:$FAKE_BRIDGE_PORT/identity-access/apps/app-test/.well-known/openid-configuration" "http://127.0.0.1:$APP_PORT/"; do
  for _ in $(seq 1 60); do curl -fs -o /dev/null "$url" && break; sleep 0.5; done
  curl -fsS -o /dev/null "$url" || { echo "did not start: $url" >&2; exit 1; }
done

echo "==> React $REACT: smoke test"
cd "$ROOT"
APP_URL="http://127.0.0.1:$APP_PORT" bunx playwright test --config "$SMOKE_CONFIG"
echo "==> React $REACT: the app from the packed package OK"
