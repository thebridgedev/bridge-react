/**
 * For tests carried over from bridge-svelte: bridge-svelte's `bridgeBootstrap(config)(event)` load contract, over this
 * package's `bootClient` and `navigation` (what `<BridgeBootstrap>` runs on every navigation). A redirect is thrown as
 * `{ status: 307, location }`, a refusal as `{ status: 403 }`, as SvelteKit's `redirect` and `error` throw them.
 */
import type { Bridge } from '@nebulr-group/bridge-auth-core';
import type { BridgeConfig } from '../core/config.js';
import { bootClient, navigation } from '../core/navigation.js';

export interface TestLoadEvent {
	readonly url: URL;
	readonly params?: Partial<Record<string, string>>;
	readonly route?: { readonly id: string | null };
	depends?(...deps: string[]): void;
}

export function bridgeBootstrap(options: BridgeConfig = {}) {
	return async function load(event: TestLoadEvent): Promise<{ bridge: Bridge }> {
		const { client, config } = bootClient(options);
		// bridge-svelte read the fragment from the browser: a test sets it on `window.location`.
		const url = new URL(event.url);
		const hash = (globalThis as { window?: { location?: { hash?: string } } }).window?.location?.hash;
		if (url.hash === '' && typeof hash === 'string' && hash !== '') url.hash = hash;
		const outcome = await navigation(client, config, url);
		if (outcome.type === 'go') throw { status: 307, location: outcome.to };
		if (outcome.type === 'forbidden') throw { status: 403 };
		return { bridge: client };
	};
}
