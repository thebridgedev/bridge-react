# Changelog

## [Unreleased]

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
