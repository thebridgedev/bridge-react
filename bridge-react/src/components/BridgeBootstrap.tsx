/**
 * Wrap the app in it, once, at the top. Its props are the settings (bridge-svelte's `bridgeBootstrap(config)`): the one
 * required one is the issuer.
 *
 * ```tsx
 * <BridgeBootstrap issuer={import.meta.env.VITE_BRIDGE_ISSUER} rules={[{ match: '/', public: true }]}>
 *   <App />
 * </BridgeBootstrap>
 * ```
 *
 * With a router, pass its location and navigate function so the router sees every navigation Bridge makes (React
 * Router: `location={useLocation()} navigate={useNavigate()}`, inside the router). Without them, the browser's own
 * history is used.
 *
 * It makes the page's Bridge client, sends email links to their pages, and guards every navigation: a page shows once
 * the route rules allow it, and the guard runs again when the session or the flags change (a sign-out in another tab,
 * a workspace switch, a flag turned off). It renders the dialogs the page opens: the upgrade dialog a plan limit opens,
 * and the "confirm it is you" dialog `withRecheck()` and `confirmItIsYou()` open. While the workspace waits to be
 * deleted, its Owner sees a notice above the page with the date and Restore (TBP-1165); `deletionNotice={false}` leaves
 * it out for an app that shows its own.
 */
import { withReturnTo, type Bridge } from '@nebulr-group/bridge-auth-core';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bridgeClient, bridgeConfig } from '../core/client.js';
import { resolveConfig, type BridgeConfig, type ResolvedConfig } from '../core/config.js';
import { canManageBilling } from '../core/flags.js';
import { normalizePath, opensForEveryone } from '../core/guard.js';
import { bootClient, navigation } from '../core/navigation.js';
import { clearNotice, notice } from '../core/notice.js';
import { cancelRecheck, recheckRequest } from '../core/recheck.js';
import { currentLocation, currentUrl, goto, guardRequests, invalidate, setRouterSource, type BridgeLocation, type BridgeNavigate } from '../core/router.js';
import { authPageAt } from '../core/routes.js';
import { closeUpgrade, upgradeRequest } from '../core/upgrade.js';
import { useStore } from '../react/hooks.js';
import { ServerConfig, ServerPageLocation } from '../react/page-location.js';
import { RecheckDialog } from './auth/RecheckDialog.js';
import { UpgradeDialog } from './billing/UpgradeDialog.js';
import { WorkspaceDeletionNotice } from './WorkspaceDeletionNotice.js';

const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface BridgeBootstrapProps extends BridgeConfig {
	children?: ReactNode;
	/** The notice an Owner sees while the workspace waits to be deleted: its date, and Restore. @default true */
	deletionNotice?: boolean;
	/** The app router's location (React Router's `useLocation()`). Without it, the browser's address is read. */
	location?: BridgeLocation;
	/** The app router's navigate function (React Router's `useNavigate()`). Without it, the browser's history is used. */
	navigate?: BridgeNavigate;
}

/** The settings as a string, so a new object with the same settings is not a new client. */
function signatureOf(options: BridgeConfig): string {
	return JSON.stringify(options, (_key, value: unknown) => {
		if (value instanceof RegExp) return `RegExp(${value.source}/${value.flags})`;
		if (typeof value === 'function') return `function:${(value as { name?: string }).name ?? ''}`;
		return value;
	});
}

/** Whether the page shows at once, with nothing to wait for: open to everyone, and nothing in the address to act on. */
function showsAtOnce(config: ResolvedConfig, here: BridgeLocation): boolean {
	if (here.hash.includes('bridge=')) return false;
	if (config.signInRequests && new URLSearchParams(here.search).has('request')) return false;
	if (config.authBase !== '' && normalizePath(here.pathname) === config.authBase) return false;
	return opensForEveryone(config, here.pathname);
}

export function BridgeBootstrap({ children, deletionNotice = true, location, navigate, ...options }: BridgeBootstrapProps) {
	const signature = signatureOf(options);
	const latest = useRef(options);
	latest.current = options;

	// The client is made as the app first renders, so every component below finds it; new settings make it again. On a
	// server render (Next.js) there is no client: a page open to everyone renders, anything else waits for the browser.
	const { client, config } = useMemo(
		(): { client: Bridge | null; config: ResolvedConfig } =>
			typeof window === 'undefined' ? { client: null, config: resolveConfig(latest.current, undefined) } : bootClient(latest.current),
		[signature],
	);

	// The address comes from the app's router when it gives one. Set before the first render reads it.
	const sourced = useRef(false);
	if (!sourced.current && typeof window !== 'undefined') {
		sourced.current = true;
		setRouterSource(location, navigate);
	}
	useIsomorphicLayoutEffect(() => {
		setRouterSource(location, navigate);
	}, [location?.pathname, location?.search, location?.hash, navigate]);

	const followed = useStore(currentLocation);
	// A server render reads the router's location as given: the module's own state is shared between requests there.
	const here = typeof window === 'undefined' && location !== undefined ? { pathname: location.pathname, search: location.search ?? '', hash: location.hash ?? '' } : followed;
	const runs = useStore(guardRequests);
	const [rerun, setRerun] = useState(0);
	/** The page (path and query) the guard let show; null until it has. */
	const [allowed, setAllowed] = useState<string | null>(null);
	const target = `${here.pathname}${here.search}`;
	/**
	 * Server session mode: the app's server decided this page by the same rules before it rendered it (bridge-nextjs's
	 * middleware), so the page it rendered shows at once, on the server and as the browser takes it over, until the
	 * guard here has decided once. Never a later page: those wait for the guard as always.
	 */
	const [serverPage, setServerPage] = useState<string | null>(config.serverSession === null ? null : target);

	// The guard, on every navigation and whenever it is asked to run again.
	useEffect(() => {
		if (client === null) return;
		let current = true;
		void navigation(client, config, currentUrl()).then((outcome) => {
			if (!current) return;
			setServerPage(null);
			if (outcome.type === 'go') {
				void goto(outcome.to, { replaceState: true });
				return;
			}
			setAllowed(outcome.type === 'show' ? target : null);
		});
		return () => {
			current = false;
		};
	}, [client, config, target, here.hash, runs, rerun]);

	// The session and the flags: the guard runs again when they change.
	useEffect(() => {
		if (client === null) return;
		const again = () => setRerun((n) => n + 1);
		const stops: (() => void)[] = [];
		stops.push(client.on('signed-in', again), client.on('signed-out', again), client.on('workspace-changed', again));
		// Nobody is left to confirm it is them: the waiting action fails as cancelled.
		stops.push(client.on('signed-out', cancelRecheck));
		// The workspace now asks for a second step this session did not give (TBP-1078): never a quiet sign-out, on a public
		// page too. The sign-in page says why and asks for the second step, or to set one up, then comes back here.
		stops.push(
			client.on('signed-out', ({ reason }) => {
				if (reason !== 'second-step-required') return;
				const url = currentUrl();
				if (authPageAt(url.pathname, config.authBase) !== null) return;
				const to = withReturnTo(`${config.authBase}/sign-in`, `${url.pathname}${url.search}`, config.returnToParam);
				// After the guard's own rerun for this sign-out; a protected page's guard has already gone to sign-in by then.
				void invalidate().finally(() => {
					setTimeout(() => {
						if (authPageAt(currentUrl().pathname, config.authBase) === null) void goto(to);
					}, 0);
				});
			}),
		);
		// Flag results change in bursts (a reload after a notice); guard once they settle.
		let first = true;
		let flagTimer: ReturnType<typeof setTimeout> | null = null;
		stops.push(
			client.flags.subscribe(() => {
				if (first) {
					first = false;
					return;
				}
				if (flagTimer !== null) clearTimeout(flagTimer);
				flagTimer = setTimeout(again, 150);
			}),
		);
		return () => {
			for (const stop of stops) stop();
			if (flagTimer !== null) clearTimeout(flagTimer);
		};
	}, [client, config]);

	const shown = allowed === target || showsAtOnce(config, here) || serverPage === target;

	return (
		<>
			{deletionNotice ? <WorkspaceDeletionNotice /> : null}
			{/* The page's address and settings for the server render of its components (sign-in, billing pages): the router's and these, never the stores'. */}
			<ServerConfig.Provider value={typeof window === 'undefined' ? config : null}>
				<ServerPageLocation.Provider value={typeof window === 'undefined' && location !== undefined ? here : null}>{shown ? children : null}</ServerPageLocation.Provider>
			</ServerConfig.Provider>
			{client !== null ? <BridgeOverlays client={client} /> : null}
		</>
	);
}

/** The dialogs and the short notice `<BridgeBootstrap>` draws over the page. */
function BridgeOverlays({ client }: { client: Bridge }) {
	const config = useStore(bridgeConfig);
	const request = useStore(upgradeRequest);
	const recheck = useStore(recheckRequest);
	const shownNotice = useStore(notice);
	const mayUpgradeStore = useMemo(() => canManageBilling(), [client, config]);
	const mayUpgrade = useStore(mayUpgradeStore);
	// Read so the overlays follow the client.
	useStore(bridgeClient);

	const Dialog = typeof config?.upgradeDialog === 'function' ? config.upgradeDialog : UpgradeDialog;
	const dialogOn = config?.upgradeDialog !== false;
	const upgradeHref = config?.paywall ?? `${config?.billingBase ?? '/subscription'}/plan`;

	return (
		<>
			{dialogOn && request ? <Dialog request={request} upgradeHref={upgradeHref} canUpgrade={mayUpgrade} onclose={closeUpgrade} /> : null}
			{shownNotice ? (
				// A step that went well, said where the person went on to (TBP-1055), never a page of its own.
				<Fragment key={shownNotice.id}>
					<div className="bridge-notice" data-bridge-notice="" role="status">
						<span>{shownNotice.text}</span>
						<button type="button" className="bridge-notice-close" aria-label="Close" data-bridge-notice-close="" onClick={clearNotice}>
							×
						</button>
					</div>
				</Fragment>
			) : null}
			{recheck ? <RecheckDialog onconfirm={recheck.confirmed} oncancel={recheck.cancelled} /> : null}
		</>
	);
}
