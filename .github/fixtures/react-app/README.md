# The app from the packed package (TBP-741, TBP-1341)

The files copied into a fresh Vite + React app made by Vite's own starter (`npm create vite -- --template react-ts`:
create-vite 5, the last to make React 18, for React 18; create-vite 9 for React 19), after `@nebulr-group/bridge-react`
is installed from the packed tarball, exactly as a developer's app does. The app is type-checked and built with the
starter's own `npm run build`, started and smoke-tested on React 18 and 19 on every pull request, before every publish
and nightly (`scripts/consumer-app.sh`, `.github/workflows/consumer-app.yml`, `starter-nightly.yml`). Everything else
(package.json, index.html, the tsconfig files, vite.config.ts, App.tsx, index.css) is the starter's own. It talks to a
fake Bridge (`fake-bridge.mjs`, auth-core's own test issuer served over HTTP), so it needs no stage app and no secret.

The files the README tells a developer to add:

- `.env` (written by the script): `VITE_BRIDGE_ISSUER`, the fake Bridge's issuer.
- `src/main.tsx`: React Router (installed, as the README's example uses it), `<BridgeBootstrap>` with the issuer, the
  router's location and navigate, one public page; everything else needs a sign-in. `/auth/*` is `<BridgeAuthRoutes>`.
  It also holds the smoke test's own pieces: `/account` (a protected page with `ProfileName`, `SignOutButton` and
  `FeatureFlag`) and `ReadyMark` (the page says when it is ready).

`smoke/smoke.spec.ts`: the sign-in page renders its form; the protected page sends a signed-out visitor to sign-in; the
public page shows at once. React has no server side of its own, so there is no app-key check here (Next.js has it).
