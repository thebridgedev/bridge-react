/**
 * A server render (Next.js) of <BridgeBootstrap>: without a server session only a page open to everyone renders; in
 * server session mode the server's middleware decided the page by the same rules first, so a protected page renders.
 */
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { BridgeBootstrap } from './BridgeBootstrap.js';
import { BridgeAuthRoutes } from './auth/BridgeAuthRoutes.js';

const ISSUER = 'https://bridge.test/identity-access/apps/app-acme';
const page = (pathname: string, serverSession?: boolean) =>
	renderToString(
		createElement(
			BridgeBootstrap,
			{ issuer: ISSUER, rules: [{ match: '/', public: true }], location: { pathname, search: '', hash: '' }, ...(serverSession === undefined ? {} : { serverSession }) },
			createElement('p', null, 'the page'),
		),
	);

describe('<BridgeBootstrap> on the server', () => {
	it('renders a public page, and nothing of a protected one, when the page holds the session', () => {
		expect(page('/')).toContain('the page');
		expect(page('/account')).not.toContain('the page');
	});

	it('renders the protected page in server session mode: the server already decided it', () => {
		expect(page('/account', true)).toContain('the page');
		expect(page('/', true)).toContain('the page');
	});

	it("renders the sign-in pages for the router's address, as the browser's first render does (no hydration mismatch)", () => {
		const html = renderToString(
			createElement(
				BridgeBootstrap,
				{ issuer: ISSUER, rules: [{ match: '/', public: true }], serverSession: true, location: { pathname: '/auth/sign-in', search: '?redirectUri=%2Faccount', hash: '' } },
				createElement(BridgeAuthRoutes),
			),
		);
		expect(html).toContain('data-bridge-auth-route="sign-in"');
	});

	it('renders the sign-in page by the settings <BridgeBootstrap> was given (hosted), as the browser does', () => {
		const html = renderToString(
			createElement(
				BridgeBootstrap,
				{ issuer: ISSUER, rules: [{ match: '/', public: true }], serverSession: true, hosted: {}, location: { pathname: '/auth/sign-in', search: '', hash: '' } },
				createElement(BridgeAuthRoutes),
			),
		);
		expect(html).toContain('data-bridge-auth-route="sign-in"');
		// Waiting for the sign-in options, as the browser's first render does: the app's "Users sign in" setting may
		// disagree with `hosted` (TBP-1354), so nothing hands over to Bridge's page before they are read.
		expect(html).toContain('data-bridge-auth-settling');
		expect(html).not.toContain('data-bridge-hosted="starting"');
	});
});
