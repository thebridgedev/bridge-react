# Quickstart

`@nebulr-group/bridge-react` puts The Bridge into a React app: sign-in, sign-up and password pages in your own app, workspaces, flags and route guards, plans and checkout, the team panel, and live updates. It needs one setting, the issuer.

This is the 1.0 alpha, built from bridge-svelte 1.0: the same components, props, settings and stores, under the same names. It runs in the browser. For Next.js, use `@nebulr-group/bridge-nextjs`, which builds on this package and adds the server side.

**Supported versions:** React 18 and 19 (peer ranges `react ^18.0.0 || ^19.0.0`, `react-dom ^18.0.0 || ^19.0.0`).

## 1. Install

```sh
npm install @nebulr-group/bridge-react@alpha
```

## 2. Set the issuer

Copy the issuer from your app's settings in Bridge into `.env` (Vite shown; any bundler that puts it in the page works):

```sh
VITE_BRIDGE_ISSUER=https://…/identity-access/apps/<your app id>
```

The issuer must be an `https` address. Only on your own machine may it be `http://localhost`. It is public: it names your app, and gives no access.

In your app's settings in Bridge, also add:

- your app's address (`https://app.example.com`, and `http://localhost:5173` while developing) as a **browser address**, so your pages may call Bridge;
- `https://app.example.com/auth` as the **email-links address**, so links in Bridge's emails (finishing sign-up, resetting a password, invites, passkey setup) land on your sign-in pages;
- optionally, an address with the **sign-out** use (`https://app.example.com/goodbye`): where people land after signing out. Without one they land on your sign-in page.

## 3. Wrap the app, and mount the sign-in pages

```tsx
// src/main.tsx
import '@nebulr-group/bridge-react/styles';
import { BridgeAuthRoutes, BridgeBootstrap } from '@nebulr-group/bridge-react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes, useLocation, useNavigate } from 'react-router';

function App() {
  return (
    <BridgeBootstrap
      issuer={import.meta.env.VITE_BRIDGE_ISSUER}
      rules={[{ match: '/', public: true }]}
      location={useLocation()}
      navigate={useNavigate()}
    >
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/auth/*" element={<BridgeAuthRoutes />} />
        <Route path="/settings" element={<Settings />} />
      </Routes>
    </BridgeBootstrap>
  );
}

createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
```

Every page is now protected except `/`, and `/auth/sign-in`, `/auth/sign-up` and the other sign-in pages work. A visitor who opens a protected page is sent to sign-in and comes back to it afterwards. A page shows once the rules allow it; a public page with no `featureFlag` shows at once.

`location` and `navigate` are your router's (React Router's `useLocation()` and `useNavigate()`; TanStack Router and Wouter give the same shapes), so the router sees every navigation Bridge makes. Without them, Bridge reads and moves the browser's history itself.

## 4. Use it in your components

```tsx
import { FeatureFlag, ProfileName, SignOutButton, bridgeFetch, useFlag, useSession } from '@nebulr-group/bridge-react';

function Header() {
  const session = useSession(); // { status: 'loading' | 'signed-out' | 'signed-in', … }
  return session.status === 'signed-in' ? (
    <p>
      <ProfileName /> <SignOutButton />
    </p>
  ) : null;
}

function Reports() {
  const reports = useFlag('reports'); // { value, reason }
  if (!reports.value) return null;
  return <FeatureFlag flagKey="export" upgrade><ExportButton /></FeatureFlag>;
}

const tickets = await bridgeFetch('/api/tickets'); // your API, with the person's token
```

Every gate is a flag, and the flag's rule says why (a privilege, a plan feature or a rollout): the owner can change it in the dashboard without a code change. App code never reads the plan to decide. The signed-in person's role and privileges are also available to app code, for display and your own choices; on the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). A page is gated with a rule's `featureFlag`:

```tsx
rules={[{ match: '/', public: true }, { match: '/reports', featureFlag: 'reports', redirectTo: '/' }]}
```

The stores bridge-svelte has are here under the same names: `session`, `user`, `signedIn`, `workspace`, `workspaces`, `me`, `flags`, `flagsStatus`, `billing`, `plans`, `usage`, `liveStatus`, `entitlements`, `billingGate`. Read one in a component with `useStore(store)`, or with its hook (`useSession`, `useUser`, `useSignedIn`, `useWorkspace`, `useWorkspaces`, `useMe`, `useBridge`). Outside React, `store.subscribe(…)` and `getBridge()` work as in bridge-svelte.

`useSession()`'s `workspace` is `{ id, standing, role, privileges }` once signed in: `role` and `privileges` are the person's, read from the access token, again at every renewal and workspace switch and kept across a reload, so they change at the next token renewal (minutes), not at once. Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout), and the owner can change it in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). (`useWorkspace()`'s `role` comes from the person's list of workspaces and fills in once that has loaded.)

## Differences from bridge-svelte

| bridge-svelte | bridge-react |
|---|---|
| `bridgeBootstrap(config)` in `+layout.ts`, `<BridgeBootstrap>` in `+layout.svelte` | `<BridgeBootstrap {...config}>` around the app, with the router's `location` and `navigate` |
| `src/routes/auth/[...bridge]/+page.svelte` | a route `/auth/*` rendering `<BridgeAuthRoutes />` (and `/subscription/*` for `<BridgeBillingRoutes />`) |
| `$session`, `$me`, `$flags` | `useSession()`, `useMe()`, `useStore(flags)` |
| `<FeatureFlag key="reports">` | `<FeatureFlag flagKey="reports">` (`key` is React's own prop) |
| snippets (`headingSnippet`, `frame`, `planCard`, …) | the same props, as React nodes or functions returning nodes |
| `bind:value` on `CodeInput`, `PhoneInput` | `value` with `onValueChange` |
| an unknown page under `/auth` is a 404 | `<BridgeAuthRoutes>` renders nothing, so your router's own 404 shows |

## All settings

```tsx
<BridgeBootstrap
  issuer                  // required: the issuer from your app's settings
  rules                   // route rules, first match wins: { match, public, featureFlag, redirectTo }
  defaultAccess           // 'protected' (default) or 'public' for routes no rule matches
  auth={{ base, afterSignIn, afterSignOut }} // '/auth', '/', the sign-in page (when Bridge names no sign-out page)
  returnToParam           // 'redirectUri'
  locale messages         // the language (one of the 12 shipped), and your own wording
  tokenOrigins            // other origins your API runs on, for bridgeFetch
  live                    // true
  storage                 // 'local' (default) or 'memory'
  hints hintsTimeoutMs    // values flag rules may read: fixed, or ({ workspace }) => ({ ... }); setHints never changes a route
  flags={{ billingManage, teamManage, appActive, auditRead }} // the flags Bridge's own screens gate on
  billing={{ base, paywall, upgradeDialog, back }}           // '/subscription', its plan page, true, '/'
  handoff linkAddress hosted                                  // off unless set
  deletionNotice          // true: the workspace deletion notice for its Owner
  location navigate       // your router's
>
```
