/**
 * Bridge core runtime — the realtime + reactive-identity wiring that every
 * Bridge capability (auth, flags, billing, …) rides on top of.
 *
 * Ported from bridge-svelte's `core/bridge-runtime.ts`. Reactive primitives are
 * translated per §5.1 (svelte `tokenStore` subscription → Zustand
 * `useBridgeStore` subscription); the realtime client, per-channel auth scoping,
 * session.snapshot fanout, and billing-family event dispatch are framework-
 * agnostic and behave identically.
 *
 * What this module does on `startBridgeRuntime()`:
 *
 *   1. Constructs a single `RealtimeClient` using `appId` + `apiBaseUrl` read
 *      from BridgeAuth's API context (the auth config is the single source of
 *      truth — no separate API base URL config for flags).
 *   2. Wires `setOnOpen` / `setOnClose` to mirror connection state into the
 *      reactive `realtimeStatus` store.
 *   3. Wires `setOnSnapshot` to call `applySessionSnapshot(...)` (drives every
 *      `bridge.*` reactive slice) and dispatch the snapshot through `bridgeEvents`.
 *   4. Wires `setOnUserState` so a server-side claims-change signal forces a
 *      `refreshTokens()` on BridgeAuth — the fresh JWT then flows back through
 *      the token-store subscription below.
 *   5. Subscribes to the Zustand token slice for realtime channel scoping
 *      (setAppId/setWorkspaceId/setUserId) and reauthorize on token refresh.
 *   6. Best-effort: attaches the billing stores to this realtime client and
 *      registers billing-family event handlers so `subscription.*` / `payment.*`
 *      / `dunning.*` / `quota.updated` / `entitlements.changed` flow into
 *      `bridgeEvents._dispatch()`. Guarded — absence of the billing bridge does
 *      not break the core runtime.
 *
 * `startBridgeRuntime()` is idempotent — repeated calls return the existing
 * instance. Call `stopBridgeRuntime()` (e.g. on provider unmount) to flush the
 * realtime client and unsubscribe from the token store.
 */
import { PRODUCTION_API_BASE_URL } from './api-address';
import {
  RealtimeClient,
  fetchBillingState,
  type BillingSubscriptionState,
  type QuotaSnapshot,
  type RealtimeClientConfig,
  type RealtimeStatus,
  type SessionSnapshotMessage,
  type UserStateMessage,
  useBridge as useBillingBridge,
} from '@nebulr-group/bridge-auth-core';

import { getBridgeAuth, useBridgeStore } from './bridge-instance';
import {
  applyCatchUpSnapshot,
  applyEntitlementsChanged,
  applySessionSnapshot,
  applySubscriptionPlanChanged,
  useSnapshotStore,
  type SessionSnapshotData,
} from './snapshot-stores';
import { bridgeEvents } from './events';
import { _setRealtimeStatus, _setRealtimeStatusDetail } from './realtime-status';
import {
  clearPendingAuthorizationChange,
  invalidateRouteGuardCache,
  pendingAuthorizationChange,
  trackAuthorizationChange,
} from './guard-cache';
import { logger } from '../utils/logger';
import { reloadSessionBilling } from './startup-reads';
import { billingEventReceived } from './billing-refresh';

const DEFAULT_API_BASE_URL = PRODUCTION_API_BASE_URL;

/**
 * Why cached gate verdicts were dropped (TBP-654): a plan change, an
 * entitlements change, a server-side user state change, a new access token
 * (sign-in, refresh, sign-out), or the billing catch-up that runs after every
 * realtime reconnect (TBP-660).
 */
export type BridgeAuthorizationChangeReason =
  | 'subscription.plan_changed'
  | 'entitlements.changed'
  | 'user.state_changed'
  | 'token'
  | 'reconnect';

let _realtime: RealtimeClient | undefined;
let _unsubscribeAuth: (() => void) | undefined;
let _currentAuthToken: string | undefined;

const _onOpenSubs = new Set<() => void>();
const _onCloseSubs = new Set<() => void>();
const _onSnapshotSubs = new Set<(msg: SessionSnapshotMessage) => void>();
const _onUserStateSubs = new Set<(event: { reason: string }) => void>();
// TBP-644 — full realtime status (state + reason + whose side + retrying).
const _onStatusSubs = new Set<(status: RealtimeStatus) => void>();
// TBP-654 — anything that can change a gate's verdict without changing a flag.
const _onAuthorizationChangeSubs = new Set<(reason: BridgeAuthorizationChangeReason) => void>();

// TBP-654 — a plan-targeted gate (`useFlag('pro-page')` in a route guard)
// depends on the user's plan, entitlements and token, not on the flag
// definition. Only a flag push used to re-evaluate gates, so an upgraded user
// stayed locked out of the page they had just paid for.
//
// Called exactly once per triggering event, and always BEFORE the event is
// dispatched to app handlers, so a handler that navigates is evaluated
// against fresh state. auth-core has already moved its billing stores when
// the billing handlers run, so the re-evaluation sees the new plan.
//
// `refresh` (TBP-654, upgrade race): whether this change needs a new token.
// A new token IS the refreshed state; a reconnect needs one only when its
// catch-up recovered a plan change (see runCatchUp).
function authorizationChanged(
  reason: BridgeAuthorizationChangeReason,
  { refresh = reason !== 'token' && reason !== 'reconnect' }: { refresh?: boolean } = {},
): void {
  invalidateRouteGuardCache();
  if (refresh) refreshForAuthorizationChange();
  for (const fn of _onAuthorizationChangeSubs) {
    try { fn(reason); } catch { /* subscriber errors swallowed */ }
  }
}

// TBP-654 (upgrade race) — the page shows a new plan as soon as
// `subscription.plan_changed` patches the store, but the access token that
// carries the new plan only arrives with the next refresh. That refresh used to
// start on `user.state_changed`, which the server publishes AFTER
// `plan_changed` (TBP-660), so a decision taken the moment the page said "Pro"
// was judged on the old token and refused (2 of 6 stage runs against
// bridge-svelte; the refresh landed ~300 ms after the click).
//
// So every authorization-affecting event starts the refresh immediately, and
// registers it as the pending authorization change that
// `settleBridgeAuthorizationChange()` waits for (bounded). One refresh per
// burst: an event that arrives while one is in flight joins it — and
// auth-core's refreshTokens() dedupes as well. No loop: the refreshed token
// only re-runs `authorizationChanged('token')`, which never refreshes, and the
// reconnect it causes is flagged self-induced. A signed-out session has no
// token to refresh and no pending change.
function refreshForAuthorizationChange(): Promise<void> | undefined {
  if (!_currentAuthToken) return undefined;
  const pending = pendingAuthorizationChange();
  if (pending) return pending;
  return trackAuthorizationChange(startRefresh());
}

/** auth-core's refresh as a promise, even if the call itself throws. */
function startRefresh(): Promise<unknown> {
  try {
    return Promise.resolve(getBridgeAuth().refreshTokens());
  } catch (err) {
    return Promise.reject(err); // includes BridgeAuth not constructed
  }
}

// TBP-660 — AppSync Events has no replay: anything published while the socket
// is down is gone. The dangerous gap is one the SDK opens itself. On a plan
// change the server sends `user.state_changed` first; we refresh the token,
// the new token reauthorizes, and reauthorize() replaces the socket, so a
// `subscription.plan_changed` published during that swap never arrives (seen
// in 1 of 8 stage runs against bridge-svelte). A reconnect we caused skips the
// token catch-up (it is already current), so nothing else repaired the plan.
//
// So after EVERY open, including one caused by reauthorize(), fetch the
// billing state once and apply it to both subscription surfaces: auth-core's
// `useBridge().subscription` (notice, gate, PlanSelector) and
// `bridge.tenant.subscription`.
//
// TBP-686 — and re-read the session snapshot and the watched quotas alongside
// it (see catchUpSessionSnapshot / catchUpQuotaSnapshots), on the FIRST open
// too. setOnOpen fires only once the subscribe is acknowledged: anything
// published before that is already in the database, so a REST read sees it,
// and anything published after arrives on the socket.
//
// Loop safety: the reads use a plain fetch (react wraps no global fetch) with
// the socket's own token. The only token they can mint is the reconcile's
// (TBP-700) and the billing read's stale-sign-in retry (TBP-762); a minted
// token that carries the same authority does not replace the socket (see
// applyTokens), so neither can cause a reauthorize loop. Rounds are
// serialized by the gate in startBridgeRuntime; this counter only marks a
// round stale when the runtime stops or is reset.
let _catchUpSeq = 0;

/** What one catch-up round recovered, for the authorization notification. */
interface CatchUpChanges {
  planChanged: boolean;
  entitlementsChanged: boolean;
}

/**
 * The billing half. Resolves `undefined` when it applied nothing (signed out,
 * failed, stale, or no plan in the answer), else whether the plan changed.
 */
async function catchUpBillingState(isStale: () => boolean): Promise<boolean | undefined> {
  // The token the socket itself is using — BridgeAuth's may lag behind it.
  const accessToken = _currentAuthToken;
  const { apiBaseUrl, appId } = resolveApiContext();
  if (!accessToken || !appId) return undefined; // signed out: no workspace billing to repair
  let state: BillingSubscriptionState;
  try {
    // TBP-762 — right after a checkout Bridge marks the sign-in out of date;
    // this read then answers 401 TOKEN_VERSION_STALE. The handler mints a
    // fresh token and the read is retried once instead of applying nothing.
    state = await fetchBillingState({ apiBaseUrl, accessToken, appId, onTokenStale: tokenStaleHandler() });
  } catch (err) {
    // Best-effort: the next push or reconnect gets another chance.
    logger.debug('[bridge-runtime] billing catch-up failed:', err);
    return undefined;
  }
  if (isStale()) return undefined;
  if (!state || typeof state.plan?.slug !== 'string') return undefined; // nothing authoritative to apply
  // An empty slice is hydration, not a change (see runCatchUp).
  const known = useSnapshotStore.getState().tenantSubscription?.plan?.slug;
  const planChanged = known != null && known !== state.plan.slug;
  try { useBillingBridge().subscription.hydrate(state); } catch { /* billing surface optional */ }
  try { applySubscriptionPlanChanged({ to: state?.plan, status: state?.status }); } catch { /* defensive */ }
  return planChanged;
}

/**
 * TBP-686 — the session-snapshot half. The server publishes `session.snapshot`
 * fire-and-forget during authorize, BEFORE the subscription is live, so on a
 * first connect it routinely loses the race and nothing replays it: tenant
 * id/name, branding and the snapshot user stayed null for the whole session.
 * `GET /session/init` returns the same payload.
 */
async function catchUpSessionSnapshot(isStale: () => boolean): Promise<CatchUpChanges> {
  const none: CatchUpChanges = { planChanged: false, entitlementsChanged: false };
  const token = _currentAuthToken;
  if (!token || typeof globalThis.fetch !== 'function') return none;
  const { apiBaseUrl, appId } = resolveApiContext();
  try {
    const res = await globalThis.fetch(`${apiBaseUrl.replace(/\/+$/, '')}/session/init`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, 'x-app-id': appId ?? '' },
    });
    if (!res.ok) return none;
    const data = (await res.json()) as SessionSnapshotData;
    // Stopped, or the session changed while this was in flight: the answer
    // describes a session we no longer have. A token change reauthorizes, and
    // that reconnect catches up again with the right token.
    // A new token for the SAME user, workspace and app is not a new session:
    // the reconcile (TBP-700) rotates the token on every open, concurrently
    // with this read.
    if (isStale() || !sameSession(token, _currentAuthToken)) return none;
    const changes = applyCatchUpSnapshot(data);
    if (data?.tenant?.entitlements) {
      // Keep auth-core's copy (what flag targeting reads) in step too —
      // TBP-941: hydration included. Only a CHANGE used to be copied, so a
      // first connect filled `bridge.tenant.entitlements` and left the copy
      // flag rules read empty: every plan-gated feature stayed locked.
      try { useBillingBridge().entitlementsStore?.applyEntitlementsChanged(data.tenant.entitlements); } catch { /* defensive */ }
    }
    return changes;
  } catch (err) {
    logger.debug('[bridge-runtime] session snapshot catch-up failed:', err);
    return none;
  }
}

// `GET /usage/quota/:metric` — the same body auth-core's own lazy hydrate
// reads, and the same shape `applyInitialSnapshot` takes. `policy` and the
// TBP-275 overage fields are optional because an older bridge-api omits them.
type QuotaCatchUpBody =
  | (Omit<QuotaSnapshot, 'percent_used' | 'policy' | 'label'> & { policy?: 'hard' | 'metered' })
  | null;

/**
 * TBP-686 — the quota half, for the one live payload the session snapshot
 * does not carry: `quota.updated`. auth-core's QuotaStore reads a metric once
 * (lazy `GET /usage/quota/:metric` on first read) and afterwards moves only on
 * pushes, so a push lost across a socket swap — every token refresh
 * reauthorizes and swaps it — froze `used` for the rest of the session, with
 * no error anywhere (seen on stage in bridge-svelte's metered specs).
 *
 * Only metrics the store already holds: a page that never read a quota has
 * nothing stale to repair and pays nothing. Best-effort per metric.
 */
async function catchUpQuotaSnapshots(isStale: () => boolean): Promise<void> {
  const token = _currentAuthToken;
  if (!token || typeof globalThis.fetch !== 'function') return;
  let quotas: ReturnType<typeof useBillingBridge>['quotas'];
  let metrics: string[];
  try {
    quotas = useBillingBridge().quotas;
    metrics = [...quotas.getAll().keys()];
  } catch {
    return; // no billing bridge or no quota surface — nothing to repair
  }
  if (metrics.length === 0) return;
  const { apiBaseUrl, appId } = resolveApiContext();
  const base = apiBaseUrl.replace(/\/+$/, '');

  await Promise.all(
    metrics.map(async (metric) => {
      // The value this repair replaces. A push that lands while the GET is in
      // flight is NEWER than the answer and must win, or the repair itself
      // would reintroduce a stale `used`.
      const before = quotas.getAll().get(metric);
      try {
        const res = await globalThis.fetch(`${base}/usage/quota/${encodeURIComponent(metric)}`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}`, 'x-app-id': appId ?? '' },
        });
        if (!res.ok) return;
        const data = (await res.json()) as QuotaCatchUpBody;
        if (isStale() || !sameSession(token, _currentAuthToken)) return; // a workspace we no longer have
        if (quotas.getAll().get(metric) !== before) return; // a push won the race
        // `null` is a real answer ("no quota configured") and drops the entry.
        quotas.applyInitialSnapshot(metric, data ?? null);
      } catch {
        // One metric failing must not skip the others.
      }
    }),
  );
}

/**
 * One catch-up round: the three reads and the user-state reconcile in
 * parallel, then ONE authorization notification for whatever they recovered.
 *
 * TBP-654 — a recovered plan change needs the token carrying it, like the push
 * it replaces. TBP-700: the reconcile in this same round mints that token (a
 * `fresh` refresh taken after every channel was live, so it sees the change),
 * and the round waits for it before notifying — no second refresh.
 *
 * TBP-686 — "change" means a known value that moved. Filling an EMPTY slice is
 * hydration: the catch-up stands in for a lost `session.snapshot` push, and a
 * delivered push fills the slices without notifying anyone. A first connect
 * whose push was lost costs no more than one whose push arrived.
 */
async function runCatchUp(
  { reconnect }: { reconnect: boolean },
  isStale: () => boolean,
  reconcile: () => Promise<void>,
): Promise<void> {
  const [billingPlanChanged, snapshot] = await Promise.all([
    catchUpBillingState(isStale),
    catchUpSessionSnapshot(isStale),
    catchUpQuotaSnapshots(isStale),
    reconcile(),
  ]);
  if (isStale()) return;
  const planChanged = billingPlanChanged === true || snapshot.planChanged;
  if (reconnect) {
    // Today's reconnect contract: gate caches drop once the billing catch-up
    // lands (and now also when the snapshot recovered something it missed).
    if (billingPlanChanged !== undefined || planChanged || snapshot.entitlementsChanged) {
      authorizationChanged('reconnect', { refresh: false });
    }
  } else if (planChanged) {
    // TBP-686 — a first connect is not a reconnect: speak up only when the
    // catch-up actually moved plan/status or entitlements.
    authorizationChanged('subscription.plan_changed', { refresh: false });
  } else if (snapshot.entitlementsChanged) {
    authorizationChanged('entitlements.changed', { refresh: false });
  }
}

/**
 * Advanced runtime overrides. Product consumers never pass these; tests and
 * the demo workspace use them to override the realtime transport.
 */
export interface StartBridgeRuntimeOptions {
  /** Pass-through realtime overrides. `apiBaseUrl`, `apiKey`, `appId`, and
   *  `getAuthToken` are owned by the runtime and ignored here. */
  realtime?: Partial<Omit<RealtimeClientConfig, 'apiBaseUrl' | 'apiKey' | 'appId' | 'getAuthToken'>>;
}

function resolveApiContext(): { apiBaseUrl: string; appId: string | undefined } {
  try {
    const ctx = getBridgeAuth().getApiContext();
    return { apiBaseUrl: ctx.apiBaseUrl ?? DEFAULT_API_BASE_URL, appId: ctx.appId };
  } catch {
    // BridgeAuth not constructed yet — fall through to defaults.
    return { apiBaseUrl: DEFAULT_API_BASE_URL, appId: undefined };
  }
}

/**
 * Start the Bridge runtime. Idempotent — repeated calls are a no-op. Reads
 * `appId` + `apiBaseUrl` from BridgeAuth's API context. Must be called AFTER
 * `initBridge({...})` — typically from `<BridgeProvider>`.
 */
export function startBridgeRuntime(options: StartBridgeRuntimeOptions = {}): void {
  if (_realtime) return;
  if (typeof window === 'undefined') return; // browser-only runtime

  const { apiBaseUrl, appId } = resolveApiContext();

  _realtime = new RealtimeClient({
    ...(options.realtime ?? {}),
    apiBaseUrl,
    apiKey: appId ?? '',
    appId,
    getAuthToken: () => _currentAuthToken,
    // TBP-644 — a refused connection gets ONE session refresh per episode
    // (auth-core enforces the once) and reconnects with the new token instead
    // of parking. A signed-out session has nothing to refresh. Loop safety:
    // the refreshed token lands in the token subscription below, whose
    // reauthorize() is a no-op while that episode is still connecting, and
    // the reconcile after the reconnect (TBP-700) mints once more and stops
    // there — a token that changes nothing does not replace the socket.
    refreshAuthToken:
      options.realtime?.refreshAuthToken ??
      (async () => {
        if (!_currentAuthToken) return undefined;
        try {
          const tokens = await getBridgeAuth().refreshTokens();
          return tokens?.accessToken ?? undefined;
        } catch {
          return undefined;
        }
      }),
  });

  const rt = _realtime;
  let _connectedOnce = false;

  // TBP-700 — bookkeeping for reconcileUserState() below.
  let _reconciling = 0;
  let _reconcileSawChange = false;
  let _reconcileSwapsInARow = 0;

  // TBP-700 — the same repair for the user's own state: role, privileges,
  // anything that bumps the server's tokenVersion and publishes
  // `user.state_changed`. That push is lost like the others when it is
  // published while the socket is being replaced, and nothing recovered it:
  // the session snapshot's `user` is read from the token being presented, and
  // a reconnect our own reauthorize() caused skipped the token refresh (the
  // TBP-644 loop guard). On stage (bridge-svelte, same wiring) a role change
  // landed in that window in 4 of 4 runs, and the user kept the old role until
  // a reload.
  //
  // The server's current tokenVersion and claims are only available by
  // minting, so every connect and reconnect ends with ONE refresh, and the
  // token that comes back is compared with the one we had (see applyTokens):
  //   - same authority (only iat/exp/jti moved): nothing was missed, and the
  //     socket that was just subscribed stays — no swap, so no loop;
  //   - anything else (tv, role, plan…): that IS the missed change. It is
  //     handled like the push would have been — gates re-check and the socket
  //     is re-authorized with the new token — and that reconnect reconciles
  //     again, which then finds nothing new.
  //
  // `fresh: true` (auth-core 0.8, TBP-700) keeps this from joining a refresh
  // that started before the channels were live, whose token could predate the
  // very change we are looking for.
  const reconcileUserState = async (trackAsPending: boolean): Promise<void> => {
    if (_realtime !== rt || !_currentAuthToken) return; // signed out: no user state
    let auth: ReturnType<typeof getBridgeAuth>;
    try {
      auth = getBridgeAuth();
    } catch {
      return; // BridgeAuth not constructed — nothing to refresh with.
    }
    _reconciling += 1;
    _reconcileSawChange = false;
    let refresh: Promise<unknown>;
    try {
      refresh = Promise.resolve(auth.refreshTokens({ fresh: true }));
    } catch (err) {
      refresh = Promise.reject(err);
    }
    // TBP-654 — on a reconnect this refresh is the pending authorization
    // change too: a plan or role change missed while the socket was down
    // lands with it, and a gate deciding meanwhile waits for it (bounded).
    if (trackAsPending && !pendingAuthorizationChange()) void trackAuthorizationChange(refresh);
    try {
      await refresh;
    } catch {
      // Best-effort: the next reconnect is the fallback.
    } finally {
      _reconciling -= 1;
      if (!_reconcileSawChange) _reconcileSwapsInARow = 0;
    }
  };

  // TBP-686 — one coalescing gate for every catch-up half. One round per open;
  // opens that land while a round is in flight fold into ONE follow-up (the
  // in-flight answer may predate the newest socket going live, so it cannot
  // stand in for it). An open storm therefore costs one extra round, not one
  // per open. The follow-up is a reconnect if ANY of the opens it folds was.
  let _catchUpInFlight = false;
  let _catchUpQueued: { reconnect: boolean } | undefined;
  const requestCatchUp = (round: { reconnect: boolean }): void => {
    // A stopped (or replaced) runtime must never fetch: its queued follow-up
    // would read the NEXT session's token.
    if (_realtime !== rt) return;
    if (!_currentAuthToken) return; // signed out: no tenant or user scope to fetch
    if (_catchUpInFlight) {
      _catchUpQueued = { reconnect: round.reconnect || !!_catchUpQueued?.reconnect };
      return;
    }
    _catchUpInFlight = true;
    const seq = _catchUpSeq;
    const isStale = () => seq !== _catchUpSeq || _realtime !== rt;
    void runCatchUp(round, isStale, () => reconcileUserState(round.reconnect))
      .catch(() => {
        // Every half is best-effort already; this backstop keeps a repair
        // failure from surfacing as an unhandled rejection in the host app.
      })
      .finally(() => {
        _catchUpInFlight = false;
        const next = _catchUpQueued;
        _catchUpQueued = undefined;
        if (next) requestCatchUp(next);
      });
  };

  // TBP-700 — when to catch up. The reads above only work if they reach the
  // server AFTER every channel is live: anything published before that is
  // already in the database and the read sees it, anything after arrives on
  // the socket. `open` fires on the FIRST accepted subscription, with the user
  // channel possibly still pending, so an auth-core that can say "all
  // subscribed" (0.8+) is asked; an older one falls back to `open`.
  //
  // One trigger for the initial connect, a genuine reconnect and the one our
  // own reauthorize() causes alike: losing pushes is a property of the socket
  // swap, whoever caused it (TBP-660), and the first connect is where the
  // snapshot push always loses its race (TBP-686).
  const realtimeWithSubscribed = _realtime as RealtimeClient & {
    setOnSubscribed?: (hook: () => void) => void;
  };
  const catchUpOnSubscribed = typeof realtimeWithSubscribed.setOnSubscribed === 'function';
  // A connection's `subscribed` always follows its `open`, so `_connectedOnce`
  // already counts this connection: it is a reconnect when an earlier one
  // subscribed.
  let _subscribedOnce = false;
  if (catchUpOnSubscribed) {
    realtimeWithSubscribed.setOnSubscribed!(() => {
      requestCatchUp({ reconnect: _subscribedOnce });
      _subscribedOnce = true;
    });
  }

  _realtime.setOnOpen(() => {
    _setRealtimeStatus('open');
    // No token refresh here any more (TBP-700): the reconcile in every
    // catch-up round mints on EVERY open, the self-induced ones included, and
    // cannot loop — see reconcileUserState and applyTokens.
    if (!catchUpOnSubscribed) requestCatchUp({ reconnect: _connectedOnce });
    _connectedOnce = true;
    for (const fn of _onOpenSubs) {
      try { fn(); } catch { /* subscriber errors swallowed */ }
    }
  });

  _realtime.setOnClose(() => {
    _setRealtimeStatus('closed');
    for (const fn of _onCloseSubs) {
      try { fn(); } catch { /* subscriber errors swallowed */ }
    }
  });

  // TBP-575 / TBP-644 — connected, handshaken, and subscribed to nothing.
  // Distinct from 'closed': no reconnect is coming, but nothing will arrive.
  // bridge-svelte wired this; react never did, so a deaf connection read as
  // 'open' here. Guarded: an older auth-core has no such hook.
  _realtime.setOnDegraded?.(() => {
    _setRealtimeStatus('degraded');
  });

  // TBP-644 — the full status: why the connection is not working, whose side
  // the fault is on, and whether it is still retrying. Guarded for the same
  // reason as setOnDegraded.
  _realtime.setOnStatusChange?.((status) => {
    _setRealtimeStatusDetail(status);
    for (const fn of _onStatusSubs) {
      try { fn(status); } catch { /* subscriber errors swallowed */ }
    }
  });

  _realtime.setOnSnapshot((msg) => {
    try { applySessionSnapshot(msg.data); } catch { /* store updates shouldn't throw, defensive */ }
    bridgeEvents._dispatch(msg);
    for (const fn of _onSnapshotSubs) {
      try { fn(msg); } catch { /* subscriber errors swallowed */ }
    }
  });

  // user.state_changed → JWT refresh. Fresh tokens flow back through the token
  // subscription below and re-bind channel scopes.
  _realtime.setOnUserState(async (msg: UserStateMessage) => {
    // TBP-654 — role / attribute / plan claims changed server-side. This
    // starts the token refresh (or joins the one a preceding plan_changed
    // started). A signed-out session has no token and gets no refresh.
    authorizationChanged('user.state_changed');
    for (const fn of _onUserStateSubs) {
      try { fn({ reason: msg.reason }); } catch { /* subscriber errors swallowed */ }
    }
    // Never rejects; a failed refresh is picked up by the next scheduled one.
    await pendingAuthorizationChange();
    // The refresh this joined may have been minted BEFORE the server bumped
    // the token version this message announces: a plan_changed that arrived
    // first started it, and the server bumps after publishing plan_changed.
    // Such a token carries the new plan but is `TOKEN_VERSION_STALE` for every
    // version-checked endpoint (seen on stage: /billing/state 401, then
    // "Subscription unavailable"). One follow-up refresh, only when the token
    // we ended up with is behind the announced version — so it cannot loop,
    // and an older server that sends no version keeps the single refresh.
    const announced = (msg as { tokenVersion?: unknown }).tokenVersion;
    if (typeof announced === 'number') {
      const tv = decodeJwtPayload(_currentAuthToken ?? '')?.tv;
      if (typeof tv === 'number' && tv < announced) {
        await refreshForAuthorizationChange();
      }
    }
  });

  // Best-effort: bind the billing stores + billing-family events to this
  // realtime client so subscription / quotas / entitlements react to live
  // pushes and flow into the unified bridge events surface. Guarded — the
  // billing bridge is optional for the minimal core slice.
  try {
    const billing = useBillingBridge();
    billing.attachToRealtimeClient(_realtime);
    // TBP-644 — the two pushes that carry the complete new value also move the
    // `bridge.tenant.*` slices, which were otherwise written only by
    // `session.snapshot`. A plan change never re-sends a snapshot, so without
    // this an upgraded app kept rendering the old plan until a reload. The slice
    // is patched BEFORE dispatch so a `bridge.events` handler that reads
    // `bridge.tenant.subscription` already sees the new plan. Lifecycle events
    // are deliberately not mirrored: their payloads carry no status.
    billing.handle({
      'subscription.plan_changed': (m) => {
        try { applySubscriptionPlanChanged(m); } catch { /* store updates shouldn't throw, defensive */ }
        authorizationChanged('subscription.plan_changed');
        billingChanged(m.kind);
        bridgeEvents._dispatch(m);
      },
      'payment.failed': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'payment.succeeded': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'subscription.created': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'subscription.updated': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'subscription.canceled': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'subscription.reactivated': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'subscription.trial_started': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'subscription.trial_ending_soon': (m) => bridgeEvents._dispatch(m),
      'subscription.trial_converted': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'subscription.trial_expired': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'dunning.entered': (m) => bridgeEvents._dispatch(m),
      'dunning.retry_scheduled': (m) => bridgeEvents._dispatch(m),
      'dunning.recovered': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'dunning.exhausted': (m) => { billingChanged(m.kind); bridgeEvents._dispatch(m); },
      'quota.updated': (m) => bridgeEvents._dispatch(m),
      'entitlements.changed': (m) => {
        // Only the payload-carrying variant has a map; the signal-only one is a no-op here.
        try { applyEntitlementsChanged(m as { entitlements?: unknown }); } catch { /* defensive */ }
        authorizationChanged('entitlements.changed');
        bridgeEvents._dispatch(m);
      },
    });
  } catch (err) {
    logger.debug('[bridge-runtime] billing bridge attach skipped:', err);
  }

  // TBP-644 — the realtime connection must be re-authorized whenever the
  // token VALUE changes: rotation (A → B), but also first sign-in
  // (none → A) and sign-out (A → none). Keying this on rotation only meant a
  // session that signed in after page load kept the anonymous connection —
  // or stayed parked after a refusal — until something else reconnected it.
  const reauthorizeForTokenChange = (): void => {
    void _realtime!.reauthorize();
  };

  // Token subscription — owns realtime channel scoping + reauthorize on
  // any token change. Capability-specific subs are layered on top by their
  // own bootstrappers. `seed` is the value present before start(): start()
  // connects with it, so it is not a change.
  const applyTokens = (accessToken: string | null | undefined, seed = false): void => {
    const prevAuthToken = _currentAuthToken;
    _currentAuthToken = accessToken ?? undefined;
    let tokenChanged = !seed && prevAuthToken !== _currentAuthToken;
    let reauthorize = tokenChanged;

    // TBP-700 — the token minted by the post-(re)connect reconcile.
    if (tokenChanged && _reconciling > 0) {
      if (_realtime!.getState?.() === 'open' && sameAuthorization(prevAuthToken, _currentAuthToken)) {
        // Only its timing moved: nothing was missed, every verdict taken with
        // the old token stands, and the socket that was just subscribed has
        // exactly this authority. Replacing it would open the very window
        // this repair exists for — and loop.
        tokenChanged = false;
        reauthorize = false;
      } else {
        // The server moved on while we were not listening: the lost
        // `user.state_changed`, recovered. Re-authorize like the push would
        // have — bounded, so a claim that differs on every mint cannot turn
        // this into a reconnect loop.
        _reconcileSawChange = true;
        if (_reconcileSwapsInARow >= MAX_RECONCILE_SWAPS) reauthorize = false;
        else _reconcileSwapsInARow += 1;
      }
    }

    // TBP-654 — a new token (sign-in, the refresh a plan change causes,
    // sign-out) invalidates every gate verdict taken with the old one.
    if (tokenChanged) authorizationChanged('token');

    // TBP-942 — quota reads carry the CURRENT token, as in bridge-svelte,
    // bridge-nextjs and bridge-angular. Only the flags bootstrap configured the
    // store, once, with the token the page started with, so the read-back
    // after a usage report (TBP-700) and every first read after a sign-in or a
    // workspace switch went out with an old session's token, or none.
    try {
      const auth = getBridgeAuth();
      const ctx = auth.getApiContext();
      useBillingBridge().quotas.configure({
        apiBaseUrl: (ctx.apiBaseUrl ?? DEFAULT_API_BASE_URL).replace(/\/+$/, ''),
        appId: ctx.appId,
        accessToken: accessToken ?? null,
        onTokenStale: tokenStaleHandler(),
      });
    } catch {
      // No BridgeAuth / billing bridge yet — quota hydration falls back to live pushes.
    }

    // TBP-941 — a different session (sign-in, workspace switch) or a token that
    // carries a different plan: read what it is entitled to now, as
    // bridge-svelte does on a renewed sign-in. A renewal that only moved
    // iat/exp (the scheduled refresh, the post-connect reconcile) reads nothing.
    if (!seed && accessToken && prevAuthToken !== accessToken && !sameAuthorization(prevAuthToken, accessToken)) {
      void reloadSessionBilling();
    }

    if (!accessToken) {
      // Logout — drop user + workspace channel scopes. The app channel keeps
      // its anonymous app-id auth. Reconnect as the signed-out session now,
      // rather than riding the old user's socket until something drops it.
      _realtime!.setUserId(undefined);
      _realtime!.setWorkspaceId(undefined);
      if (reauthorize) reauthorizeForTokenChange();
      return;
    }

    const claims = decodeJwtPayload(accessToken);
    if (claims) {
      _realtime!.setAppId(typeof claims.aid === 'string' ? claims.aid : undefined);
      _realtime!.setWorkspaceId(typeof claims.tid === 'string' ? claims.tid : undefined);
      _realtime!.setUserId(typeof claims.sub === 'string' ? claims.sub : undefined);
    }

    // setUserId is a no-op when the user is unchanged (token-only refresh),
    // and a setter-driven reconnect waits out a backoff and cannot lift a
    // parked refusal — so reauthorize explicitly on every value change.
    if (reauthorize) reauthorizeForTokenChange();
  };

  // Seed from current token state, then subscribe for changes.
  applyTokens(useBridgeStore.getState().tokens?.accessToken ?? null, true);
  let _prevToken = useBridgeStore.getState().tokens?.accessToken ?? null;
  _unsubscribeAuth = useBridgeStore.subscribe((state) => {
    const next = state.tokens?.accessToken ?? null;
    if (next !== _prevToken) {
      _prevToken = next;
      applyTokens(next);
    }
  });

  // Best-effort start. RealtimeClient gracefully no-ops if the workspace's
  // `/realtime/config` returns `kind: 'noop'`.
  void _realtime.start();
}

/**
 * Stop the runtime. Idempotent — safe to call without a prior start. Flushes the
 * realtime client and unsubscribes from the token store. Subscriber sets are NOT
 * cleared so re-start picks up existing capability extensions.
 *
 * The module-level state is dropped **synchronously**, before the awaited
 * `client.stop()` flush. This matters for React 18/19 StrictMode: the dev-only
 * simulated remount runs the provider's cleanup and its re-mount effect back to
 * back in the same synchronous commit, so a `stop()` that only cleared
 * `_realtime` after its first `await` would still look "started" to the
 * immediately-following `startBridgeRuntime()` — which would bail out as a
 * no-op, and then the in-flight stop would land and leave the runtime dead.
 * Clearing up-front makes a synchronous stop→start pair actually restart.
 */
export async function stopBridgeRuntime(): Promise<void> {
  if (_unsubscribeAuth) {
    _unsubscribeAuth();
    _unsubscribeAuth = undefined;
  }
  const client = _realtime;
  _realtime = undefined;
  _currentAuthToken = undefined;
  _catchUpSeq += 1; // an in-flight catch-up must not land after stop
  clearPendingAuthorizationChange();
  if (client) {
    try { await client.stop(); } catch { /* already stopped, ignore */ }
  }
}

/**
 * Get the shared RealtimeClient. Returns `undefined` if `startBridgeRuntime()`
 * hasn't run yet. Used by capability bootstrappers (e.g. flag attach) to register
 * their own bridge/cache against the same channel.
 */
export function getBridgeRealtime(): RealtimeClient | undefined {
  return _realtime;
}

/** Get the current access token cached for the realtime client's getAuthToken. */
export function getCurrentAuthToken(): string | undefined {
  return _currentAuthToken;
}

/** Subscribe to realtime `open` events. Returns an unsubscribe fn. */
export function onBridgeRealtimeOpen(handler: () => void): () => void {
  _onOpenSubs.add(handler);
  return () => _onOpenSubs.delete(handler);
}

/** Subscribe to realtime `close` events. Returns an unsubscribe fn. */
export function onBridgeRealtimeClose(handler: () => void): () => void {
  _onCloseSubs.add(handler);
  return () => _onCloseSubs.delete(handler);
}

/** Subscribe to `session.snapshot` messages. Returns an unsubscribe fn. */
export function onBridgeRealtimeSnapshot(
  handler: (msg: SessionSnapshotMessage) => void,
): () => void {
  _onSnapshotSubs.add(handler);
  return () => _onSnapshotSubs.delete(handler);
}

/**
 * Subscribe to realtime status changes (TBP-644): state, the machine-readable
 * reason, whose side a fault is on (`app` / `config` / `bridge` / `network`),
 * whether the client is still retrying, a docs link and a support ref. Fires
 * on every change, not with the current value — read `realtimeStatusDetail` /
 * `useRealtimeStatusDetail()` for that. Returns an unsubscribe fn.
 */
export function onBridgeRealtimeStatus(handler: (status: RealtimeStatus) => void): () => void {
  _onStatusSubs.add(handler);
  return () => _onStatusSubs.delete(handler);
}

/**
 * Subscribe to changes that can alter a gate's verdict without a flag changing
 * (TBP-654): plan change, entitlements change, user state change, new access
 * token. Every `useFlag` / `<FeatureFlag>` has already re-evaluated and
 * auth-core's feature-flag cache is already dropped when subscribers run. Use
 * it to re-check a guard of your own. Returns an unsubscribe fn.
 */
export function onBridgeAuthorizationChange(
  handler: (reason: BridgeAuthorizationChangeReason) => void,
): () => void {
  _onAuthorizationChangeSubs.add(handler);
  return () => _onAuthorizationChangeSubs.delete(handler);
}

/** Subscribe to server-side `user.state_changed` signals. */
export function onBridgeRealtimeUserState(
  handler: (event: { reason: string }) => void,
): () => void {
  _onUserStateSubs.add(handler);
  return () => _onUserStateSubs.delete(handler);
}

/** Test-only — reset module-level state between unit tests. */
export function __resetBridgeRuntime(): void {
  _onOpenSubs.clear();
  _onCloseSubs.clear();
  _onSnapshotSubs.clear();
  _onUserStateSubs.clear();
  _onStatusSubs.clear();
  _onAuthorizationChangeSubs.clear();
  clearPendingAuthorizationChange();
  _currentAuthToken = undefined;
  _catchUpSeq += 1;
  if (_unsubscribeAuth) {
    _unsubscribeAuth();
    _unsubscribeAuth = undefined;
  }
  _realtime = undefined;
}

// ── helpers ─────────────────────────────────────────────────────────────────

/**
 * TBP-762 — the handler that renews an out-of-date sign-in, for billing and
 * quota reads (`onTokenStale`). Undefined when BridgeAuth is not constructed
 * or the installed auth-core predates it (the read then simply fails, as
 * before).
 */
export function tokenStaleHandler(): (() => Promise<string | null>) | undefined {
  try {
    const auth = getBridgeAuth() as ReturnType<typeof getBridgeAuth> & {
      tokenStaleHandler?: () => () => Promise<string | null>;
    };
    return typeof auth.tokenStaleHandler === 'function' ? auth.tokenStaleHandler() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * TBP-700 — how many reconcile-driven socket replacements may follow one
 * another before the reconcile stops replacing the socket (it still adopts the
 * token). A genuine missed change costs one; a second is a change published
 * during that swap. More than a few in a row means a claim differs on every
 * mint, and replacing the socket forever would be the TBP-644 loop again.
 */
const MAX_RECONCILE_SWAPS = 3;

/** Claims that differ on every mint without meaning anything changed. */
const PER_MINT_CLAIMS = new Set(['iat', 'exp', 'nbf', 'jti', 'auth_time']);

/** Same user, workspace and app — the scope a catch-up read belongs to. */
function sameSession(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const ca = decodeJwtPayload(a);
  const cb = decodeJwtPayload(b);
  if (!ca || !cb) return false;
  return ca.sub === cb.sub && ca.tid === cb.tid && ca.aid === cb.aid;
}

/**
 * TBP-700 — two tokens carry the same authority: every claim is equal except
 * the per-mint ones. Unreadable tokens are never the same.
 */
function sameAuthorization(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false;
  const ca = decodeJwtPayload(a);
  const cb = decodeJwtPayload(b);
  if (!ca || !cb) return false;
  const keys = new Set([...Object.keys(ca), ...Object.keys(cb)]);
  for (const k of keys) {
    if (PER_MINT_CLAIMS.has(k)) continue;
    if (JSON.stringify(ca[k]) !== JSON.stringify(cb[k])) return false;
  }
  return true;
}

/** Decode a JWT payload without signature verification (client context only). */
function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * TBP-762 — a live billing event re-reads the plan list, the current plan and
 * the billing state (`core/billing-refresh.ts` owns the rule; lifecycle kinds
 * it does not list are ignored there). Never throws.
 */
function billingChanged(kind: string): void {
  try {
    billingEventReceived(kind);
  } catch {
    /* billing store unavailable (tests) — the live patch still applied */
  }
}
