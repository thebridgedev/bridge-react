/**
 * What `<BridgeBootstrap>` does on every navigation, without React: it makes the page's Bridge client, sends email
 * links to their pages, and decides whether the page may show (bridge-svelte's `bridgeBootstrap` load function, the same
 * steps in the same order).
 */
import { readEmailLink, readReturnTo, type Bridge } from '@nebulr-group/bridge-auth-core';
import { startClient } from './client.js';
import { resolveConfig, type BridgeConfig, type ResolvedConfig } from './config.js';
import { fallBackFromBrowserFont } from './font.js';
import { decide, normalizePath, opensForEveryone, signInPageHeld, type GuardDecision } from './guard.js';
import { authPageAt, pageForLink } from './routes.js';
import { signInPageHeld as leakOfferHeld } from './sign-in-hold.js';
import { get } from './store.js';

/** How long a navigation waits for Bridge before deciding as if nobody were signed in. */
const READY_WAIT_MS = 8000;

/** What a navigation comes to. */
export type NavigationOutcome =
	| { readonly type: 'show' }
	| { readonly type: 'go'; readonly to: string }
	| { readonly type: 'forbidden' };

function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(undefined), ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			() => {
				clearTimeout(timer);
				resolve(undefined);
			},
		);
	});
}

/**
 * Whether the paywall's reason holds now: the workspace has no plan. The app's active flag is off for that, and also for
 * a workspace that is locked for payment, and a flag result can lag Bridge's billing by a moment after the lock is
 * lifted or a plan is chosen, so the flag alone does not send the page away. Bridge's billing facts are read now,
 * not taken from what is held; only "needs a plan" goes to the paywall. When they cannot be read, the flag decides.
 */
async function needsPlanNow(client: Bridge): Promise<boolean> {
	if (client.isLocked()) return false;
	const facts = await within(client.billing.gate(), READY_WAIT_MS);
	return facts === undefined ? true : facts.access === 'needs_plan';
}

/**
 * The decision for a visitor Bridge could not tell us about: signed out, with no flag results. What the guard falls back
 * to when the startup work fails in a way nothing else caught, so a sign-in problem never breaks a page.
 */
function signedOutDecision(config: ResolvedConfig, url: URL): GuardDecision {
	return decide(config, {
		path: url.pathname,
		target: `${normalizePath(url.pathname)}${url.search}`,
		session: { status: 'signed-out', reason: 'never-signed-in' },
		flags: { enabled: () => false },
		returnTo: readReturnTo(url, config.returnToParam),
	});
}

/** The guard's decision for a page, waiting for the client and flag results as the page needs. */
export async function guard(client: Bridge, config: ResolvedConfig, url: URL): Promise<GuardDecision> {
	// A page open to everyone shows at once: the client starts in the background, and nothing waits for it.
	if (opensForEveryone(config, url.pathname)) return { type: 'allow' };
	await within(client.ready, READY_WAIT_MS);
	const flagsNeeded = authPageAt(normalizePath(url.pathname), config.authBase) === null;
	if (flagsNeeded && get(client.flags.status) !== 'ready') await within(client.flags.load(), READY_WAIT_MS);
	const input = {
		path: url.pathname,
		target: `${normalizePath(url.pathname)}${url.search}`,
		session: client.session.get(),
		holding: signInPageHeld(),
		// Route rules read the app's hints alone: a page's own (`setHints`) never changes a route decision.
		flags: client.flags.forRoutes(),
		returnTo: readReturnTo(url, config.returnToParam),
		signInHeld: leakOfferHeld(),
	};
	const decision = decide(config, input);
	if (decision.type !== 'redirect' || decision.reason !== 'paywall') return decision;
	return (await needsPlanNow(client)) ? decision : decide(config, { ...input, locked: true });
}

/** Makes (or keeps) the page's client for these settings. */
export function bootClient(options: BridgeConfig): { client: Bridge; config: ResolvedConfig } {
	if (typeof window === 'undefined') {
		throw new Error('[bridge] <BridgeBootstrap> runs in the browser. Render it only on the client.');
	}
	// Bridge inherits the app's font; only a page still in the browser's default serif gets a system stack.
	fallBackFromBrowserFont();
	const config = resolveConfig(options, undefined);
	return { client: startClient(config), config };
}

/**
 * One navigation: the steps bridge-svelte's load function takes, in its order. `url` is where the browser is.
 */
export async function navigation(client: Bridge, config: ResolvedConfig, url: URL): Promise<NavigationOutcome> {
	fallBackFromBrowserFont();
	const path = normalizePath(url.pathname);

	// A sign-in request in the address is taken once, then the same page is loaded without it, so the address the
	// navigation ends on never shows it: while it is unspent, anyone holding it could sign in on it.
	if (config.signInRequests && url.searchParams.has('request')) {
		await client.request.use(url.searchParams.get('request') ?? '').catch(() => undefined);
		const clean = new URL(url);
		clean.searchParams.delete('request');
		return { type: 'go', to: `${clean.pathname}${clean.search}${clean.hash}` };
	}

	// An email link lands on the email-links address with its token in the fragment: on to its page.
	const link = readEmailLink(url.hash);
	if (link !== null) {
		const page = `${config.authBase}/${pageForLink(link)}`;
		if (path !== page) return { type: 'go', to: `${page}${url.hash}` };
	}
	if (config.authBase !== '' && path === config.authBase) return { type: 'go', to: `${config.authBase}/sign-in${url.search}` };

	// An unknown page under the auth or billing base is left to the app's router: `<BridgeAuthRoutes>` and
	// `<BridgeBillingRoutes>` render nothing for it, so the app's own 404 shows.

	// Whatever goes wrong while reading the stored sign-in, renewing it or loading flags, the visitor is treated as signed
	// out and the page decides from that: a public page shows, a page that needs sign-in sends the visitor to sign in.
	const decision = await guard(client, config, url).catch(() => signedOutDecision(config, url));
	switch (decision.type) {
		case 'sign-in':
		case 'redirect':
			return { type: 'go', to: decision.to };
		case 'forbidden':
			return { type: 'forbidden' };
		case 'allow':
			return { type: 'show' };
	}
}
