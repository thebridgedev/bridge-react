# The app from the packed package (TBP-741)

A small Vite + React app that installs `@nebulr-group/bridge-react` from the packed tarball, exactly as a developer's app
does, and is built, started and smoke-tested on React 18 and 19 before every publish (`scripts/consumer-app.sh`,
`.github/workflows/consumer-app.yml`, bridge-svelte's workflow with this fixture). It talks to a fake Bridge
(`fake-bridge.mjs`, auth-core's own test issuer served over HTTP), so it needs no stage app and no secret.

- `src/main.tsx`: React Router, `<BridgeBootstrap>` with the router's location and navigate, one public page;
  everything else needs a sign-in. `/auth/*` is `<BridgeAuthRoutes>`.
- `/account`: a protected page with `ProfileName`, `SignOutButton` and `FeatureFlag`.
- `smoke/smoke.spec.ts`: the sign-in page renders its form; the protected page sends a signed-out visitor to sign-in; the
  public page shows at once. React has no server side of its own, so there is no app-key check here (Next.js has it).
