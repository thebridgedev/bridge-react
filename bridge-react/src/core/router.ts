/**
 * How the package reads the address and moves between pages, without depending on a router. `<BridgeBootstrap>`
 * takes the app router's `location` and `navigate` (React Router's `useLocation()` and `useNavigate()` have these
 * shapes; TanStack Router and Wouter give the same), so the router sees every navigation the package makes. Without
 * them, the browser's own history is used.
 */
import { get, writable, type Readable } from './store.js';

/** Where the browser is: the parts of the address a router gives. */
export interface BridgeLocation {
	readonly pathname: string;
	/** The query, with its `?`, or `''`. */
	readonly search: string;
	/** The fragment, with its `#`, or `''`. */
	readonly hash: string;
}

/** Goes to a path of this app (`/reports?x=1`). With `replace`, the current history entry is replaced. */
export type BridgeNavigate = (to: string, options?: { replace?: boolean }) => void;

function readBrowser(): BridgeLocation {
	if (typeof window === 'undefined') return { pathname: '/', search: '', hash: '' };
	const { pathname, search, hash } = window.location;
	return { pathname, search, hash };
}

function same(a: BridgeLocation, b: BridgeLocation): boolean {
	return a.pathname === b.pathname && a.search === b.search && a.hash === b.hash;
}

const locationStore = writable<BridgeLocation>(readBrowser());
/** Bumped by `goto(…, { invalidateAll: true })`: `<BridgeBootstrap>` runs the route guard again. */
const guardRuns = writable(0);

/** The navigation the app's router does, set by `<BridgeBootstrap>`; null: the browser's history. */
let appNavigate: BridgeNavigate | null = null;
let browserWatched = false;

/** The address the package reads: the app router's, else the browser's. */
export const currentLocation: Readable<BridgeLocation> = { subscribe: locationStore.subscribe };
/** How many times the guard was asked to run again. */
export const guardRequests: Readable<number> = { subscribe: guardRuns.subscribe };

function refreshFromBrowser(): void {
	if (appNavigate !== null) return;
	const next = readBrowser();
	if (!same(get(locationStore), next)) locationStore.set(next);
}

function watchBrowser(): void {
	if (browserWatched || typeof window === 'undefined') return;
	browserWatched = true;
	window.addEventListener('popstate', refreshFromBrowser);
	window.addEventListener('hashchange', refreshFromBrowser);
}

/**
 * Sets where the address comes from. With the app router's location, the package follows it; without, it follows
 * the browser (back, forward, and its own navigations).
 */
export function setRouterSource(location: BridgeLocation | undefined, navigate: BridgeNavigate | undefined): void {
	appNavigate = navigate ?? null;
	if (location !== undefined) {
		const next = { pathname: location.pathname, search: location.search ?? '', hash: location.hash ?? '' };
		if (!same(get(locationStore), next)) locationStore.set(next);
		return;
	}
	watchBrowser();
	refreshFromBrowser();
}

function browserNavigate(to: string, options: { replace?: boolean } = {}): void {
	if (typeof window === 'undefined') return;
	const url = new URL(to, window.location.href);
	if (url.origin !== window.location.origin) {
		if (options.replace) window.location.replace(url.href);
		else window.location.assign(url.href);
		return;
	}
	if (options.replace) window.history.replaceState(window.history.state, '', url.href);
	else window.history.pushState(null, '', url.href);
	locationStore.set(readBrowser());
}

/**
 * Goes to `to`, through the app's router when it has one. `invalidateAll` runs the route guard again also when the
 * address does not change (as SvelteKit's `goto(…, { invalidateAll: true })` reruns its load functions). An address
 * on another origin is a full page load.
 */
export async function goto(to: string, options: { replaceState?: boolean; invalidateAll?: boolean } = {}): Promise<void> {
	const replace = options.replaceState === true;
	let external = false;
	if (typeof window !== 'undefined') {
		try {
			external = new URL(to, window.location.href).origin !== window.location.origin;
		} catch {
			external = false;
		}
	}
	if (external || appNavigate === null) browserNavigate(to, { replace });
	else appNavigate(to, { replace });
	if (options.invalidateAll) guardRuns.update((n) => n + 1);
}

/** Runs the route guard again, on the address the page is at. */
export async function invalidate(): Promise<void> {
	guardRuns.update((n) => n + 1);
}

/** The page's address now, as a URL. */
export function currentUrl(): URL {
	const here = get(locationStore);
	const origin = typeof window === 'undefined' ? 'http://localhost' : window.location.origin;
	return new URL(`${here.pathname}${here.search}${here.hash}`, origin);
}

/** Replaces the address bar's entry without a navigation (an email link's token taken from the fragment). */
export function replaceState(url: string | URL): void {
	if (typeof window === 'undefined') return;
	window.history.replaceState(window.history.state, '', url.toString());
	if (appNavigate === null) locationStore.set(readBrowser());
}

/** For tests: back to the browser's history and address. */
export function resetRouter(): void {
	appNavigate = null;
	locationStore.set(readBrowser());
	guardRuns.set(0);
}
