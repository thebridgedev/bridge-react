# Changelog

## [Unreleased]

### Changed

- Docs only: a flag's rule now reads "can be changed in the dashboard without a code change" everywhere (it said "the owner can change"). No code change.

## [1.0.0-alpha.12] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.52 (docs only). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Changed

- **Docs wording: your own server checks again (TBP-1367).** Where the docs say the signed-in person's role and privileges are never a security check on the page, they used to add "the server always checks again", which read as if Bridge's server did that check for your own endpoints. They now say: your server must check again (with a flag or the server Actor's privileges). Docs and doc comments only; no code change.

## [1.0.0-alpha.11] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.51 (its fixes are on its server, which this package has none of). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41.

### Fixed

- **`requireFlag(key, { redirectTo })` decides like a route.** It read the page's flag results, so a page's `setHints` could turn it on and skip its redirect. It now reads `flags.forRoutes()` (the app's hints alone), as the route rules and bridge-svelte's and bridge-angular's `requireFlag` do. What shows or hides something on the page (`useFlag`, `flag`, `<FeatureFlag>`) still reads the page's results, `setHints` included.

## [1.0.0-alpha.10] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.50 (hints that reach route rules, TBP-1368). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.41 (was alpha.40).

### Added

- **`<BridgeBootstrap hints hintsTimeoutMs>`: the hints can be a function (TBP-1368), as in bridge-svelte.** `hints: ({ workspace }) => hints | Promise<hints>`, `workspace` being `{ id }`, or null for a visitor. It is called before the first flag load, so the first route decision already has its answer (the guard waits for it), and again at every workspace switch. The old workspace's hints are dropped at once and never used for the new one. Fixed hints keep working. If the function throws or takes longer than `hintsTimeoutMs` (default 2000), flags are read without the app's hints, so a flag that needs one stays off and the route stays closed, with a `[bridge]` warning once per session. The function is read when the client starts.

### Changed

- **Fixed `hints` now go with the first flag load.** Before, they were set once the client had started, which meant a second load, so the first route check could see results without them.
- **`flags.setHints` is the page's layer, and never changes a route decision.** It adds the page's own hints over the app's (the page wins on a key, and each call replaces the page's layer only). The route guard reads auth-core's `flags.forRoutes()` (the results route rules read: app hints only).
- **Hint keys starting with `bridge:` are left out** of every app hint (auth-core alpha.41), with one `[bridge]` warning. They are The Bridge's own facts.

## [1.0.0-alpha.9] - 2026-12-23

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.49 (the signed-in person's role and privileges, TBP-1367). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.40 (was alpha.39).

### Added

- **The signed-in person's role and privileges (TBP-1367), as in bridge-svelte.** `useSession()` (and the `session` store) gives `workspace` as `{ id, standing, role, privileges }`: `role` (`string | null`) and `privileges` (`readonly string[]`), read from the access token by auth-core, again at every renewal and workspace switch, and kept across a reload. They are for display and the app's own choices: every gate is best made a feature flag, and on the page they are never a security check, because the server always checks again. They change at the next token renewal (minutes), not at once. `useWorkspace()` is unchanged (its `role` still comes from the person's list of workspaces). Additive: nothing existing changes.

## [1.0.0-alpha.8] - 2026-12-21

Caught up with lead `@nebulr-group/bridge-svelte` 1.0.0-alpha.47 (its real-starter test and README fix, TBP-1341). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.39 (unchanged). No change in this package's code (TBP-1360).

### Fixed

- **The README's example runs as written.** It uses React Router but never said to install it, and it left out the `<BrowserRouter>` around `App` and the `createRoot(…).render(…)` call that `useLocation` and `useNavigate` need. The README now says `npm install react-router` (only for the example; any router, or none, works), shows the router around `App`, and says what to leave out without a router.
- **Tested on an app made by Vite's own starter (TBP-1341).** The packed-package test app is now made by `create-vite` with the `react-ts` template on React 18 and 19, without prompts and with one retry, plus the README's files only, on every pull request, before every publish and nightly. It replaces the hand-written app.

## [1.0.0-alpha.7] - 2026-12-18

On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.39 (was 1.0.0-alpha.38): no change in this package; auth-core's server sign-in session now says what to fix when Bridge refuses a sign-in request (TBP-1355), which `@nebulr-group/bridge-nextjs` uses. Lead version unchanged.

## [1.0.0-alpha.6] - 2026-12-18

Caught up with lead version `@nebulr-group/bridge-svelte` 1.0.0-alpha.45 plus its sign-in mismatch message (TBP-1354, bridge-svelte#133, unreleased). On `@nebulr-group/bridge-auth-core` 1.0.0-alpha.38 (was 1.0.0-alpha.37): `signInMismatch` (TBP-1354).

### Added

- **A clear message when the app's sign-in setting and the code disagree (TBP-1354), as in bridge-svelte.** Every mode logs one console warning per page load when the app's "Users sign in" setting and the code disagree. **The hosted page is off** while the app is set to sign people in there (whatever the code says): the sign-in pages that would hand over to it show, in development, "This app is set to sign people in on Bridge's hosted page, but that page is off for it. Change Your app → Users sign in → In your app." In production they show only "Sign-in isn't set up yet.", since that hand-over cannot work. **The code passes `hosted`** while the app is set to sign people in on its own pages: in development the sign-in page shows "This app is set to sign people in on your own pages, but this project sends them to Bridge's hosted page. Change Your app → Users sign in → On Bridge's pages, or remove `hosted` from the code." In production nothing changes: the page hands over to Bridge's hosted page exactly as before, and only the console warning says so. Development is Vite's `import.meta.env.DEV`, else `process.env.NODE_ENV === 'development'` as Next.js sets it; Bridge's options carry no app mode. Nobody is sent to another page than before; unknown (an older Bridge, an app from before the setting) stays as before. With `hosted` in the code, the sign-in page reads the options before it hands over, in every mode, because a hosted page that is off can only be known from them (in server session mode it used to hand over at once; the first render, on the server too, is the waiting spinner). New message keys `login.notSetUp`, `login.mismatch.hostedPageOff`, `login.mismatch.codeUsesHosted`, in all twelve languages.

## [1.0.0-alpha.5] - 2026-12-11

Still on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.37 and built from bridge-svelte 1.0.0-alpha.43. Release branch: v1.0.

### Fixed

- **Server session mode: the package's components render on the server with the settings `<BridgeBootstrap>` was given.** The sign-in, billing and profile components read the package's settings store while rendering, and a server never sets it (it is shared between requests), so a server render drew them as if nothing were configured: with `hosted`, the sign-in page drew a spinner on the server and `<HostedSignIn>` in the browser, React's hydration error #418. They now read the settings `<BridgeBootstrap>` resolved for that render. Found by bridge-nextjs's stage run (TBP-1190).

## [1.0.0-alpha.4] - 2026-12-11

Still on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.37 and built from bridge-svelte 1.0.0-alpha.43. Release branch: v1.0.

### Fixed

- **Server session mode: the sign-in and billing pages render on the server for the page's own address.** A server render (Next.js) of `<BridgeAuthRoutes>`, `<SignInForm>` and `<BridgeBillingRoutes>` read the package's address store, which on a server never holds the page (it is shared between requests), so it drew nothing for `/auth/sign-in` and the browser's first render drew the form: React's hydration error #418. They now read the router's `location` that `<BridgeBootstrap>` was given. Found by bridge-nextjs's packed-package app (TBP-1190).

## [1.0.0-alpha.3] - 2026-12-11

Still on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.37 and built from bridge-svelte 1.0.0-alpha.43. Release branch: v1.0.

### Changed

- **Server session mode signs in with the app's own forms again, unless the app says hosted.** With `serverSession`, the sign-in and sign-up pages follow the app's "Where users sign in" setting, as without it: the app's own forms (the sign-in starts on the server, and the forms sign in on its request), or Bridge's hosted page when the app chose it. This takes back 1.0.0-alpha.2's change: Bridge accepts sign-in with the app's own forms in this mode. An app that turned Bridge's hosted page off needs Bridge's TBP-1315 for that; until then, such an app chooses the hosted page in its setting.

## [1.0.0-alpha.2] - 2026-12-11

Still on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.37 and built from bridge-svelte 1.0.0-alpha.43. Release branch: v1.0.

### Changed

- **Server session mode signs in on Bridge's hosted page.** With `serverSession`, the sign-in and sign-up pages open Bridge's hosted page on a sign-in the app's server started, whatever the app's "Where users sign in" setting says. Signing in with the app's own forms in this mode waits for Bridge to support it (TBP-1315); the forms' path stays in the package, off, until then.

### Fixed

- **Server session mode: a protected page the server rendered shows.** On a server render (Next.js) `<BridgeBootstrap>` drew only pages open to everyone; in server session mode the app's server (bridge-nextjs's middleware) has already decided the page by the same rules, so the page it rendered now shows, on the server and as the browser takes it over, until the browser's guard has decided once. Later navigations wait for the guard as before.

## [1.0.0-alpha.1] - 2026-12-11

Caught up with `@nebulr-group/bridge-auth-core` **1.0.0-alpha.37** (exact pin; was alpha.35), the server sign-in session (TBP-1320), so `@nebulr-group/bridge-nextjs` loads one copy of auth-core. Still built from bridge-svelte 1.0.0-alpha.43, with the page side of bridge-svelte's server session (TBP-1318, not released there yet) ported. Release branch: v1.0.

### Added

- **`<BridgeBootstrap serverSession>`**: for an app whose server holds the sign-in session (`@nebulr-group/bridge-nextjs`, or a server of your own on `@nebulr-group/bridge-auth-core/server`). `true` for the routes at `/auth/session`, or the path the server's `session.base` names; passed on to auth-core's `createBridge({ serverSession })` under the same name. The page then takes only 5-minute access tokens from its server's token route and keeps nothing in the browser's storage; the sign-in and sign-up pages start the sign-in on the server (`<base>/start`) and sign in on its request, or open Bridge's hosted page on it, so the server trades the code. "Sign in with your phone" is not offered in this mode (its code would sign in the page, not the server). Off by default: apps without a server session work as before. Names proposed for the server session (TBP-1320, approved by the lead and the owner's batch), may change before beta.

## [1.0.0-alpha.0] - 2026-12-11

The first 1.0 alpha of `@nebulr-group/bridge-react`, built from **bridge-svelte 1.0.0-alpha.43** (caught up with that version) on `@nebulr-group/bridge-auth-core` 1.0.0-alpha.35 (caught up with auth-core alpha.35, exact pin). Release branch: v1.0 (the `v1` branch is the 0.9 line, which stays on `main` and the `latest` tag).

### Added

- **Everything bridge-svelte 1.0 does, for React apps (TBP-1189), under the same names (TBP-840).** Sign-in on the app's own pages and on Bridge's hosted page, sign-up, passkeys, the second step, profile and security settings, connected tools, approvals and device sign-in, workspaces (choose, create, leave), flag-based route guards and `<FeatureFlag>`, plans, checkout, invoices, usage and the billing notices, the team panel with activity, the workspace deletion notice, live updates, and the 12 languages. The components draw bridge-svelte's markup, classes and `--bridge-*` tokens; `@nebulr-group/bridge-react/styles` is bridge-svelte's stylesheet, with the rules bridge-svelte keeps inside its components added.
- **`<BridgeBootstrap>`** is the setup: bridge-svelte's `bridgeBootstrap(config)` settings as its props (`issuer`, `rules` with `match`, `public`, `featureFlag`, `redirectTo`, `defaultAccess`, `auth`, `billing`, `flags`, …), plus the app router's `location` and `navigate` so the router sees every navigation Bridge makes (the browser's history without them). It guards every navigation and runs the guard again when the session or the flags change.
- **`<BridgeAuthRoutes>`** and **`<BridgeBillingRoutes>`** read their page from the address under their base, so one route each (`/auth/*`, `/subscription/*`) serves every page, with any router.
- **The stores** bridge-svelte has (`session`, `user`, `signedIn`, `workspace`, `workspaces`, `me`, `flags`, `flagsStatus`, `billing`, `plans`, `usage`, `liveStatus`, `entitlements`, `billingGate`, …), with the same values; read one with `useStore(store)` or the hooks `useSession`, `useUser`, `useSignedIn`, `useMe`, `useWorkspace`, `useWorkspaces`, `useBridge`, `useFlag`, `useQuota`.
- `bridgeFetch`, `requireFlag`, `withRecheck` / `confirmItIsYou`, `logout`, hand-off mode, hosted mode, `storage: 'memory'`: as in bridge-svelte.
- Every request with the person's token names `bridge-react/<version>` (then auth-core) in `Bridge-Client` (TBP-1257). A package built on bridge-react names itself first with the `packages` setting (`<BridgeBootstrap packages={[{ name, version }]}>`, the same name and shape as auth-core's `createBridge`), so a Next.js app says `bridge-nextjs/<version> bridge-react/<version> auth-core/<version>`.
- Supported versions: React 18 and 19, tested from the packed package before every publish, with a small Vite app built from it and smoke-tested in Chromium (TBP-825, TBP-741). A test keeps the README's line equal to the peer ranges, and an export test keeps the public names equal to the naming table.

### Differences from bridge-svelte

- `<FeatureFlag flagKey="…">`: `key` is React's own prop.
- Svelte's bindable values are a value with a callback: `CodeInput` and `PhoneInput` `onValueChange`, `RolePicker` `onValueChange`, `ProfileMenu` `onOpenChange`.
- Snippets are props of the same names taking React nodes, or functions returning them where the snippet takes arguments.
- An unknown page under the auth or billing base renders nothing, so the app's router shows its own 404.
- `requireFlag(key, { redirectTo })` answers whether the flag is on (and sends the person on when it is off), as there is no load function to stop.
- No server part: React has none of its own. `@nebulr-group/bridge-nextjs` builds on this package and adds it.
