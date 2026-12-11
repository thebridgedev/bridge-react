/**
 * Hooks over the package's stores. Every store (`session`, `me`, `flags`, `billing`, …) has the same name and value as
 * in bridge-svelte; a component reads one with `useStore(store)`, and the common ones have their own hook. Each one is
 * safe before `<BridgeBootstrap>` has made the client: it gives the empty value, then the real one.
 */
import type { Bridge, FlagReason, Me, MyWorkspace, SessionState, SessionUser } from '@nebulr-group/bridge-auth-core';
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { bridgeClient, bridgeConfig } from '../core/client.js';
import type { ResolvedConfig } from '../core/config.js';
import { currentLocation, currentUrl, type BridgeLocation } from '../core/router.js';
import { flagReason, flag } from '../core/flags.js';
import { ServerConfig, ServerPageLocation } from './page-location.js';
import { noteSession, quotaStore, readState, trackingOf, type QuotaHandle, type QuotaState } from '../core/quota.js';
import type { Readable } from '../core/store.js';
import { me, session, signedIn, user, workspace, workspaces, type Resource } from '../core/stores.js';

/**
 * A store's value, rendering again when it changes.
 *
 * ```tsx
 * const facts = useStore(billing); // { value, loading, error }
 * ```
 */
export function useStore<T>(store: Readable<T>): T {
	const source = useMemo(() => {
		// The first value comes from a subscription that is kept until React's own one starts, so a store that starts
		// work when watched (a resource's fetch) starts it once, not once for the first read and again for the watch.
		let value = undefined as T;
		let first: (() => void) | undefined = store.subscribe((v) => (value = v));
		const letGo = () => {
			first?.();
			first = undefined;
		};
		// A render React throws away never subscribes: let go after a while.
		const timer = setTimeout(letGo, 1000);
		return {
			subscribe(changed: () => void) {
				const stop = store.subscribe((next) => {
					if (Object.is(next, value)) return;
					value = next;
					changed();
				});
				clearTimeout(timer);
				letGo();
				return stop;
			},
			read: () => value,
		};
	}, [store]);
	return useSyncExternalStore(source.subscribe, source.read, source.read);
}

/** The page's Bridge client, or null before `<BridgeBootstrap>` has made it. */
export function useBridge(): Bridge | null {
	return useStore(bridgeClient);
}

/** Who is signed in: `loading`, `signed-out` (with why) or `signed-in` (with the user and workspace). */
export function useSession(): SessionState {
	return useStore(session);
}

/** The signed-in user (from the token), or null. */
export function useUser(): SessionUser | null {
	return useStore(user);
}

/** Whether someone is signed in. */
export function useSignedIn(): boolean {
	return useStore(signedIn);
}

/** The signed-in person's profile, fetched from Bridge: `{ value, loading, error }`. */
export function useMe(): Resource<Me> {
	return useStore(me);
}

/** The person's workspaces, with names and logos: `{ value, loading, error }`. */
export function useWorkspaces(): Resource<readonly MyWorkspace[]> {
	return useStore(workspaces);
}

/** The current workspace: its id and standing, with its name, logo and the person's role; null when there is none. */
export function useWorkspace(): (MyWorkspace & { readonly standing: string | null }) | null {
	return useStore(workspace);
}

/**
 * A flag's value and why it has it. Every gate is a flag, and its rule says why (a privilege, a plan feature or a
 * rollout). A flag Bridge gave no result for gives `fallback` (default `false`), so gates fail closed.
 *
 * ```tsx
 * const reports = useFlag('reports');
 * return reports.value ? <Reports /> : null;
 * ```
 */
export function useFlag<T = boolean>(key: string, fallback?: T): { readonly value: T; readonly reason: FlagReason | null } {
	const valueStore = useMemo(() => flag<T>(key, fallback), [key, fallback]);
	const reasonStore = useMemo(() => flagReason(key), [key]);
	const value = useStore(valueStore);
	const reason = useStore(reasonStore);
	return useMemo(() => ({ value, reason }), [value, reason]);
}

/**
 * Live numbers for one metric, for your own UI: `{ loading, unlimited, used, limit, remaining, warningLevel, kind,
 * snapshot }`, and `subscribe` for the numbers as a store. Numbers only, never a gate.
 */
export function useQuota(metric: string): QuotaHandle {
	const [, setTick] = useState(0);
	const keyRef = useRef(metric);
	keyRef.current = metric;
	useEffect(() => {
		const update = () => setTick((n) => n + 1);
		let stopQuota: (() => void) | undefined;
		let stopSession: (() => void) | undefined;
		const stopClient = bridgeClient.subscribe((client) => {
			stopQuota?.();
			stopSession?.();
			stopQuota = stopSession = undefined;
			if (client !== null) {
				const t = trackingOf(client);
				stopQuota = client.quotas.subscribe((m) => {
					if (m === keyRef.current) update();
				});
				stopSession = client.session.subscribe((s) => {
					noteSession(t, s.status === 'signed-in' ? `${s.user.id}|${s.workspace?.id ?? ''}` : null);
					// A person signing in is what lets a read made before it start.
					queueMicrotask(update);
				});
			}
			update();
		});
		return () => {
			stopClient();
			stopQuota?.();
			stopSession?.();
		};
	}, [metric]);
	const state: QuotaState = readState(metric);
	const store = useMemo(() => quotaStore(() => keyRef.current), []);
	return { ...state, subscribe: store.subscribe };
}

/** The address the package reads (the app router's, else the browser's), as a URL. Internal. */
export function usePageUrl(): URL {
	const here: BridgeLocation = useStore(currentLocation);
	// A server render reads the page's address from <BridgeBootstrap>, as the browser's first render reads it from the store.
	const given = useContext(ServerPageLocation);
	return useMemo(
		() => (typeof window === 'undefined' && given !== null ? new URL(`${given.pathname}${given.search}${given.hash}`, 'http://localhost') : currentUrl()),
		[here, given],
	);
}

/** The resolved settings while rendering: the store's in the browser, `<BridgeBootstrap>`'s in a server render. Internal. */
export function useConfig(): ResolvedConfig | null {
	const stored = useStore(bridgeConfig);
	const given = useContext(ServerConfig);
	return typeof window === 'undefined' && given !== null ? given : stored;
}
