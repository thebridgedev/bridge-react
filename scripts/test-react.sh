#!/usr/bin/env bash
# Runs the package's type check, unit tests, build and the demo's build on React 18 or 19, in a copy of the repo.
#
#   scripts/test-react.sh 19     React 19 (the repo's own versions)
#   scripts/test-react.sh 18     React 18
#
# BRIDGE_AUTH_CORE=file:/path/to/auth-core.tgz tests against an auth-core that is not published yet.
set -euo pipefail

REACT="${1:?usage: scripts/test-react.sh <18|19>}"
case "$REACT" in 18|19) ;; *) echo "React $REACT is not a supported major (18 or 19)" >&2; exit 2 ;; esac
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="${REACT_WORKDIR:-$(mktemp -d)}"
if [ -z "${REACT_WORKDIR:-}" ]; then trap 'rm -rf "$WORK"' EXIT; else mkdir -p "$WORK"; fi

tar --exclude=node_modules --exclude=dist --exclude=test-reports --exclude=.git -cf - -C "$ROOT" . | tar -xf - -C "$WORK"
cd "$WORK"

REACT="$REACT" bun -e '
  const fs = require("node:fs");
  const core = process.env.BRIDGE_AUTH_CORE;
  const major = process.env.REACT;
  for (const file of ["bridge-react/package.json", "demo/package.json"]) {
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const deps of [pkg.dependencies ?? {}, pkg.devDependencies ?? {}]) {
      for (const name of ["react", "react-dom", "@types/react", "@types/react-dom"]) if (deps[name]) deps[name] = `^${major}.0.0`;
    }
    if (core && pkg.dependencies?.["@nebulr-group/bridge-auth-core"]) pkg.dependencies["@nebulr-group/bridge-auth-core"] = core;
    fs.writeFileSync(file, JSON.stringify(pkg, null, "\t") + "\n");
  }
'

echo "==> React $REACT: install"
bun install
node -e 'const v=require(require.resolve("react/package.json", { paths: ["bridge-react"] })).version; if (!v.startsWith(process.argv[1] + ".")) { console.error(`expected React ${process.argv[1]}, got ${v}`); process.exit(1); } console.log(`React ${v}`)' "$REACT"
echo "==> React $REACT: type check"
bun run check
echo "==> React $REACT: unit tests"
bun run test:unit
echo "==> React $REACT: build the package and the demo"
bun run build:bridge
bun run build
echo "==> React $REACT: OK"
