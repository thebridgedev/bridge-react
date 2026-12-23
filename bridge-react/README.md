# The Bridge for React

`@nebulr-group/bridge-react` adds sign-in in your own pages, workspaces, flag-based route guards, plans and checkout, the team panel and live updates to a React app, with one setting (the issuer) and two components.

**Supported versions:** React 18 and 19 (peer ranges `react ^18.0.0 || ^19.0.0`, `react-dom ^18.0.0 || ^19.0.0`). Both are built and tested from the packed package before every publish, and a small Vite app built from it is smoke-tested in Chromium.

> **This is the 1.0 alpha**, built from bridge-svelte 1.0 on `@nebulr-group/bridge-auth-core` 1.0 and the new Bridge API. It installs from the `alpha` tag; `latest` stays on 0.x until 1.0.0. It runs in the browser. For Next.js, use `@nebulr-group/bridge-nextjs`, which builds on this package and adds the server side.

**[The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-react)** is a hosted backend for SaaS apps: sign-in, multi-tenant workspaces, Stripe subscriptions with plan limits, and feature flags, managed from one dashboard.

## Install

```sh
npm install @nebulr-group/bridge-react@alpha
npm install react-router   # only for the example below; any router, or none, works
```

## The whole integration

```sh
# .env: the issuer from your app's settings in Bridge
VITE_BRIDGE_ISSUER=https://…/identity-access/apps/<your app id>
```

```tsx
// src/main.tsx (React Router shown; any router, or none, works)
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
        <Route path="/reports" element={<Reports />} />
      </Routes>
    </BridgeBootstrap>
  );
}

// useLocation and useNavigate need the router around App
createRoot(document.getElementById('root')!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
```

`Home` and `Reports` stand for your own pages. Without a router, leave out `location` and `navigate`: Bridge then uses the browser's history, and `<BridgeAuthRoutes />` goes on the page your app serves at `/auth/*`.

`<BridgeBootstrap>` takes the same settings as bridge-svelte's `bridgeBootstrap(config)`, as props: `issuer`, `rules` (`match`, `public`, `featureFlag`, `redirectTo`), `defaultAccess`, `auth`, `billing`, `flags`, `locale`, `messages`, `storage`, `hosted`, `serverSession`, … Every page no rule marks `public` needs a signed-in person; a rule's `featureFlag` gates a page on a flag. Pass your router's `location` and `navigate` so it sees every navigation Bridge makes; without them the browser's history is used. `serverSession` (`true`, or the path of the server's session routes) is for an app whose server holds the sign-in session, such as a Next.js app with `@nebulr-group/bridge-nextjs`: the page then takes only 5-minute access tokens from its server, and sign-in starts there.

In your app's settings in Bridge, add your app's address as a browser address and `https://<your app>/auth` as its email-links address. See the [Quickstart](https://github.com/thebridgedev/bridge-react/blob/v1.0/learning/quickstart/quickstart.md).

## In your components

```tsx
import { FeatureFlag, SignOutButton, bridgeFetch, useFlag, useSession } from '@nebulr-group/bridge-react';

const session = useSession();            // loading | signed-out | signed-in (with the user and workspace: id, standing, role, privileges)
const reports = useFlag('reports');      // { value, reason }: every gate is a flag
<FeatureFlag flagKey="reports" upgrade><Reports /></FeatureFlag>
await bridgeFetch('/api/tickets');       // your API, with the person's token
```

Every store bridge-svelte has is here under the same name (`session`, `user`, `workspace`, `workspaces`, `me`, `flags`, `billing`, `plans`, `usage`, `liveStatus`, `entitlements`, …); read one in a component with `useStore(store)`, or the hooks `useSession`, `useUser`, `useMe`, `useWorkspace`, `useWorkspaces`, `useSignedIn`, `useBridge`, `useFlag`, `useQuota`. `<FeatureFlag>` takes the flag's key as `flagKey` (`key` is React's own prop).

`useSession()`'s `workspace` is `{ id, standing, role, privileges }` once signed in: `role` and `privileges` are the person's, read from the access token, again at every renewal and workspace switch and kept across a reload, so they change at the next token renewal (minutes), not at once. Every gate is best made a feature flag: the flag's rule says why (a privilege, a plan feature or a rollout), and the owner can change it in the dashboard without a code change. The signed-in person's role and privileges are also available to app code, for display and your own choices. On the page they are never a security check: your server must check again (with a flag or the server Actor's privileges). (`useWorkspace()`'s `role` comes from the person's list of workspaces and fills in once that has loaded.)

### Hints that reach route rules

A flag whose rule reads a hint (the flag `dashboard-preview` with the rule `betaEnrolled eq true`) can gate a route. Give the hints to `<BridgeBootstrap>`:

```tsx
<BridgeBootstrap
  rules={[{ match: '/dashboard-preview', featureFlag: 'dashboard-preview', redirectTo: '/dashboard' }]}
  hints={async ({ workspace }) => ({ betaEnrolled: workspace !== null && (await api.isBetaEnrolled(workspace.id)) })}
>
```

`workspace` is `{ id }`, or null for a visitor. The function is called before the first flag load, so the first route decision already has its answer (the guard waits for it), and again at every workspace switch, which drops the old workspace's hints at once. Fixed values work too (`hints={{ country: 'SE' }}`). If it throws or takes longer than `hintsTimeoutMs` (2000), flags are read without your hints: a flag that needs one stays off and the route stays closed, with one `[bridge]` warning. `getBridge().flags.setHints(...)` is for things that change on a page, and never affects a route rule. What redirects or guards reads the app's hints alone: the route `rules` and `requireFlag(key, { redirectTo })`. What shows or hides something on the page reads the page's results, `setHints` included: `useFlag`, `flag` and `<FeatureFlag>`. Browser hints can be changed by the visitor, so a route that protects data is decided on your server, with your server's own hints (for example `bridgeMiddleware({ hints })` in `@nebulr-group/bridge-nextjs`). Who the person is always comes from their token; keys starting with `bridge:` are left out.

## What it gives you

| Area | Pieces |
|---|---|
| Sign-in | `BridgeAuthRoutes` (sign-in, sign-up, verify-email, forgot-password, set-password, invite, workspaces, handoff, profile, security, team, device, phone), `ProfileMenu`, `SignInForm`, `SignUpForm`, `VerifyEmail`, `ForgotPassword`, `SetPassword`, `InviteLanding`, `WorkspaceChooser`, `SignOutButton`, `ProfileName`, `RecheckDialog` with `withRecheck` and `confirmItIsYou` |
| Security settings | `MyProfile`, `ProfileSecuritySettings`, `SecuritySettings`, `PasskeyManager`, `ConnectedTools`, `ChangePassword`, `EmailSettings`, `DeleteAccount` |
| Gates | route `rules`, `FeatureFlag`, `useFlag`, `flag`, `requireFlag`, the paywall: all on flag results, never a role or the plan |
| Billing | `BridgeBillingRoutes`, `PlanPicker`, `BillingPortalButton`, `SubscriptionStatus`, `CurrentPlan`, `CurrentUsage`, `NextInvoice`, `Invoices`, `BillingDetails`, `Addons`, `BillingNotice`, `QuotaBanner`, `QuotaGate`, `Entitled`, `CheckoutNotice`, `UpgradeDialog`, `bridgeFetch` |
| Team | `TeamPanel`, `MemberList`, `InviteDialog`, `InviteList`, `EditMemberDialog`, `WorkspaceForm`, `ProfileForm`, `ActivityList` |
| State | the stores above, `useStore`, `getBridge()` |
| Hand-off | `HandoffSignIn`, `readHandoff`, `handoffSignIn`: a sign-in page for a command-line tool |
| Hosted mode | `hosted={{}}`: `/auth/sign-in` sends people to the page Bridge hosts for the app, and `/auth/callback` finishes the sign-in |

The components draw the same markup, classes and `--bridge-*` tokens as bridge-svelte's: one stylesheet (`@nebulr-group/bridge-react/styles`) restyles both.

All the guides: [the learning docs](https://github.com/thebridgedev/bridge-react/tree/v1.0/learning).

## Release notes

The 1.0 line ships from the release branch: v1.0 (the `v1` branch is the 0.9 line). See [CHANGELOG.md](https://github.com/thebridgedev/bridge-react/blob/v1.0/CHANGELOG.md); each release names the bridge-svelte version it has caught up with.

## License

[MIT](https://github.com/thebridgedev/bridge-react/blob/main/LICENSE) © Nebulr.

The providers' logos on the sign-in buttons are their owners' artwork, used unchanged under each owner's brand rules; see [NOTICE](NOTICE). The passkey icon is a trademark of FIDO Alliance, Inc. Built by [The Bridge](https://thebridge.dev/?utm_source=npm&utm_medium=readme&utm_campaign=bridge-react).
