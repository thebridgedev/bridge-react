/**
 * Every billing page from one component, at the billing base (`billing.base`, default `/subscription`) and every path
 * under it. With React Router:
 *
 * ```tsx
 * <Route path="/subscription/*" element={<BridgeBillingRoutes />} />
 * ```
 *
 * Serves, under `billing.base`:
 * - (the base): the current plan, "Manage billing", "Add a card" while the workspace waits for one, this period's usage,
 *   the add-ons the app sells, the plans to change to, the billing details and the invoices
 * - `invoices/<id>`: one invoice's billing details, printable (not an invoice)
 * - `plan`: the paywall: where the route guard sends a workspace whose app is not active. Once a plan is active it goes
 *   on to the page the person was headed for.
 * - `success`: where checkouts of earlier versions returned: it goes on to the subscription page, with the checkout's
 *   details kept
 * - `error`: where a failed checkout lands
 *
 * Checkout returns to the subscription page itself, which confirms the payment there ("You're on Pro now") and shows the
 * plan. A return from checkout is confirmed on any of the first three. An unknown page renders nothing, so the app's own
 * 404 shows. Every page has a "Back" link to the app (`billing.back`, or the `back` prop).
 *
 * Customising, in rungs:
 * 1. `--bridge-*` CSS tokens restyle the pages.
 * 2. `frame(page, content)` replaces everything around the content on every page; `heading(page)` replaces each page's
 *    heading.
 * 3. To own one page, route it before this one in your router; the other pages keep working.
 * 4. Headless: PlanPicker, CurrentPlan, SubscriptionStatus, BillingPortalButton, AddCardButton, CurrentUsage,
 *    NextInvoice, Addons, BillingDetails, Invoices, InvoicePrint, CheckoutNotice and the `billing` and `plans` stores.
 *
 * `invoices`, `billingDetails`, `addCard`, `usage`, `nextInvoice` and `addons` set to false leave those sections off the
 * subscription page.
 */
import { readReturnTo, STANDARD_FLAGS } from '@nebulr-group/bridge-auth-core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { bridgeConfig } from '../../core/client.js';
import { flag } from '../../core/flags.js';
import type { BridgeMessageKey } from '../../core/i18n.js';
import { normalizePath } from '../../core/guard.js';
import { goto } from '../../core/router.js';
import { billingInvoiceId, isUnder, parseBillingPage, type BillingPage } from '../../core/routes.js';
import { usePageUrl, useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Spinner } from '../shared/Spinner.js';
import { AddCardButton } from './AddCardButton.js';
import { Addons } from './Addons.js';
import { BillingDetails } from './BillingDetails.js';
import { CheckoutNotice } from './CheckoutNotice.js';
import { CurrentPlan } from './CurrentPlan.js';
import { CurrentUsage } from './CurrentUsage.js';
import { InvoicePrint } from './InvoicePrint.js';
import { Invoices } from './Invoices.js';
import { NextInvoice } from './NextInvoice.js';
import { PlanPicker } from './PlanPicker.js';

export interface BridgeBillingRoutesProps {
	/** Replaces everything around the content, on every page. */
	frame?: (page: BillingPage, content: ReactNode) => ReactNode;
	/** Replaces each page's heading. */
	heading?: (page: BillingPage) => ReactNode;
	/** Where the "Back" link goes, or `false` for no link. @default `billing.back`, else '/' */
	back?: string | false;
	/** Confirm and announce a return from checkout. `false` leaves it to your own CheckoutNotice. @default true */
	checkoutNotice?: boolean;
	/** Show the invoices on the subscription page. @default true */
	invoices?: boolean;
	/** Show the billing details (the buyer on invoices) on the subscription page. @default true */
	billingDetails?: boolean;
	/** Show "Add a card" while the workspace waits for a card. @default true */
	addCard?: boolean;
	/** The app's name, where the billing details say who sends invoices. @default 'the app' */
	appName?: string;
	/** Show the add-ons the app sells, with Add and Remove, on the subscription page (none sold: nothing shows). @default true */
	addons?: boolean;
	/** Show this period's usage of each metric the plan counts, with its cost (nothing counted: nothing shows). @default true */
	usage?: boolean;
	/** The metrics' names on the usage card, by key, such as `{ qr_codes: 'QR codes' }`, over their names in Bridge. @default the metric's name in Bridge, else the key as words */
	usageLabels?: Readonly<Record<string, string>>;
	/** Show what the next invoice comes to so far, under the usage (nothing billed: nothing shows). @default true */
	nextInvoice?: boolean;
}

const DEFAULT_HEADINGS: Record<BillingPage, BridgeMessageKey> = {
	manage: 'billing.routes.subscription',
	plan: 'billing.routes.choosePlan',
	success: 'billing.routes.subscription',
	error: 'billing.paymentNotConfirmed',
	invoice: 'billing.routes.invoice',
};

export function BridgeBillingRoutes({ frame, heading, back, checkoutNotice = true, invoices = true, billingDetails = true, addCard = true, appName, addons = true, usage = true, usageLabels, nextInvoice = true }: BridgeBillingRoutesProps) {
	const t = useTranslator();
	const config = useStore(bridgeConfig);
	const url = usePageUrl();
	const base = config?.billingBase ?? '/subscription';
	const manageHref = base || '/';
	const appActiveStore = useMemo(() => flag(config?.flagKeys.appActive ?? STANDARD_FLAGS.appActive), [config]);
	const appActive = useStore(appActiveStore);

	// The rest of the path under the billing base: what bridge-svelte's catch-all route parameter holds.
	const path = normalizePath(url.pathname);
	const rest = isUnder(path, base) ? path.slice(base.length) : null;
	const current = rest === null ? null : parseBillingPage(rest);
	const invoiceId = rest === null ? null : billingInvoiceId(rest);
	const returnTo = readReturnTo(url.href, config?.returnToParam) ?? config?.afterSignIn ?? '/';
	// The "Back" link: the page the person was headed for when it is in the address, else the app's home.
	let backHref: string | null;
	if (current === 'invoice') backHref = manageHref;
	else if (back === false || (back === undefined && config?.billingBack === null)) backHref = null;
	else backHref = back ?? readReturnTo(url.href, config?.returnToParam) ?? config?.billingBack ?? '/';

	// An old checkout's return address, `/subscription/success`: on to the subscription page, with the checkout's details
	// kept so the payment is confirmed there.
	useEffect(() => {
		if (current !== 'success') return;
		void goto(`${manageHref}${url.search}`, { replaceState: true });
	}, [current, manageHref, url.search]);

	// On the plan page: once a plan was chosen here and the app is active, go on.
	const [chosen, setChosen] = useState(false);
	const leaving = useRef(false);
	useEffect(() => {
		if (current !== 'plan' || !chosen || !appActive || leaving.current) return;
		leaving.current = true;
		void goto(returnTo, { invalidateAll: true });
	}, [current, chosen, appActive, returnTo]);

	if (current === null) return null;
	const p = current;

	const content = (
		<>
			{checkoutNotice && p !== 'error' && p !== 'invoice' ? <CheckoutNotice onConfirmed={p === 'plan' ? () => setChosen(true) : undefined} /> : null}
			{backHref !== null ? (
				<a className="bridge-billing-back" href={backHref} data-bridge-billing-back="">
					<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
						<path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
					</svg>
					{t('billing.routes.back')}
				</a>
			) : null}
			{heading ? heading(p) : <h1 className="bridge-billing-heading">{t(DEFAULT_HEADINGS[p])}</h1>}

			{p === 'manage' ? (
				<>
					<p className="bridge-billing-text">{t('billing.routes.manageIntro')}</p>
					<CurrentPlan />
					{addCard ? <AddCardButton className="bridge-billing-action" /> : null}
					{usage ? <CurrentUsage labels={usageLabels} /> : null}
					{nextInvoice ? <NextInvoice labels={usageLabels} /> : null}
					{addons ? <Addons /> : null}
					<PlanPicker heading={t('billing.routes.changePlan')} />
					{billingDetails ? <BillingDetails appName={appName} /> : null}
					{invoices ? <Invoices /> : null}
				</>
			) : p === 'invoice' && invoiceId ? (
				<InvoicePrint id={invoiceId} />
			) : p === 'plan' ? (
				<>
					<p className="bridge-billing-text">{t('billing.routes.planIntro')}</p>
					<PlanPicker onChanged={() => setChosen(true)} />
				</>
			) : p === 'success' ? (
				<Spinner />
			) : p === 'error' ? (
				<>
					<p className="bridge-billing-text">{t('billing.routes.errorText')}</p>
					<a className="bridge-btn-primary bridge-billing-action" href={manageHref}>
						{t('billing.routes.backToSubscription')}
					</a>
				</>
			) : null}
		</>
	);

	return (
		<div data-bridge-billing-route={p} style={{ display: 'contents' }}>
			{frame ? frame(p, content) : <div className="bridge-billing-page">{content}</div>}
		</div>
	);
}
