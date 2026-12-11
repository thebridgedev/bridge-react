/**
 * Server session mode in the page (bridge-svelte TBP-1318, ported): the setting, and starting a sign-in on the app's
 * server. The browser side runs end to end in bridge-nextjs.
 */
import { describe, expect, it, vi } from 'vitest';
import { isBridgeError, type Bridge } from '@nebulr-group/bridge-auth-core';
import { resolveConfig } from './config.js';
import { hostedPageOn, signInOnServer, startServerSignIn } from './server-sign-in.js';

const ISSUER = 'https://bridge.test/identity-access/apps/app-acme';

describe('the serverSession setting', () => {
	it('is off unless set, true for /auth/session, or the server\'s base', () => {
		expect(resolveConfig({ issuer: ISSUER }, undefined).serverSession).toBeNull();
		expect(resolveConfig({ issuer: ISSUER, serverSession: false }, undefined).serverSession).toBeNull();
		expect(resolveConfig({ issuer: ISSUER, serverSession: true }, undefined).serverSession).toBe('/auth/session');
		expect(resolveConfig({ issuer: ISSUER, serverSession: '/account/session/' }, undefined).serverSession).toBe('/account/session');
		expect(() => resolveConfig({ issuer: ISSUER, serverSession: 'auth/session' }, undefined)).toThrow(/must start with "\/"/);
	});
});

describe('starting a sign-in on the app\'s server', () => {
	it('posts the return to the start route, same-origin, and reads the request and the hosted page', async () => {
		const fetchFn = vi.fn(async () => Response.json({ request: 'req-0123456789abcdef', url: 'https://bridge.test/sign-in/app-acme/?request=req-0123456789abcdef' }));
		const started = await startServerSignIn('/auth/session', '/reports', fetchFn as unknown as typeof fetch);
		expect(started.request).toBe('req-0123456789abcdef');
		const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('/auth/session/start');
		expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', body: JSON.stringify({ returnTo: '/reports' }) });
		expect(hostedPageOn(started, 'sign-up')).toBe('https://bridge.test/sign-in/app-acme/?request=req-0123456789abcdef&page=sign-up');
		expect(hostedPageOn(started, 'sign-in')).toBe(started.url);
		expect(hostedPageOn({ request: 'x', url: null }, 'sign-in')).toBeNull();
	});

	it('says why it could not start: too many starts, the server set up wrong, the server down', async () => {
		const answer = (response: Response) => (async () => response) as unknown as typeof fetch;
		const many = await startServerSignIn('/auth/session', null, answer(Response.json({ code: 'too-many', message: 'Too many sign-ins.' }, { status: 429, headers: { 'retry-after': '42' } }))).catch((error: unknown) => error);
		expect(isBridgeError(many, 'rate-limited')).toBe(true);
		expect((many as { retryAfterSeconds: number }).retryAfterSeconds).toBe(42);
		const wrong = await startServerSignIn('/auth/session', null, answer(Response.json({ code: 'misconfigured', message: 'needs https' }, { status: 500 }))).catch((error: unknown) => error);
		expect(isBridgeError(wrong, 'misconfigured')).toBe(true);
		const down = await startServerSignIn('/auth/session', null, (async () => Promise.reject(new TypeError('offline'))) as unknown as typeof fetch).catch((error: unknown) => error);
		expect(isBridgeError(down, 'network')).toBe(true);
	});

	it('puts the request in use once per page client, so moving between sign-in and sign-up starts no second one', async () => {
		let current: string | null = null;
		const client = { request: { current: async () => current, use: async (id: string) => void (current = id) } } as unknown as Bridge;
		const fetchFn = vi.fn(async () => Response.json({ request: 'req-0123456789abcdef', url: null }));
		await signInOnServer(client, '/auth/session', '/', fetchFn as unknown as typeof fetch);
		await signInOnServer(client, '/auth/session', '/', fetchFn as unknown as typeof fetch);
		expect(current).toBe('req-0123456789abcdef');
		expect(fetchFn).toHaveBeenCalledOnce();
	});
});

describe('where a sign-in happens in server session mode', () => {
	it("is Bridge's hosted page until Bridge supports the app's own forms there (TBP-1315)", async () => {
		const { hostedInSession } = await import('./server-sign-in.js');
		expect(hostedInSession('/auth/session')).toBe(true);
		expect(hostedInSession(null)).toBe(false);
	});
});
