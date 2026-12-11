/**
 * Confirms a checkout the person just came back from, and says how it went. `<BridgeBillingRoutes>` shows it on its
 * pages; to land a checkout anywhere else, put it on that page:
 *
 * ```tsx
 * <CheckoutNotice />
 * ```
 *
 * It renders nothing unless the address is a return from checkout. It then confirms the checkout once, shows the
 * outcome, takes the checkout's parameters off the address and fetches the billing facts again. `children` replaces the
 * text.
 */
import { readCheckoutReturn, type BillingFacts } from '@nebulr-group/bridge-auth-core';
import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import { errorMessage } from '../../core/i18n.js';
import { readCardSaved } from '../../core/invoices.js';
import { replaceState } from '../../core/router.js';
import { billing } from '../../core/stores.js';
import { cx } from '../../react/cx.js';
import { useTranslator } from '../../react/translator.js';

// One confirmation per checkout, however many notices are on the page.
let lastConfirmation: { readonly session: string; readonly facts: Promise<BillingFacts> } | null = null;

type Outcome = { readonly state: 'confirming' } | { readonly state: 'success'; readonly planName: string | null } | { readonly state: 'failed'; readonly error: string };

export interface CheckoutNoticeProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
	/** Show a close button once the outcome is known. @default true */
	dismissible?: boolean;
	/** Called once the checkout is confirmed, with the new facts. */
	onConfirmed?: (facts: BillingFacts) => void;
	/** Replaces the text. */
	children?: (outcome: Outcome) => ReactNode;
}

function cleanAddress() {
	const url = new URL(location.href);
	url.searchParams.delete('stripe_success');
	url.searchParams.delete('session_id');
	replaceState(url);
}

export function CheckoutNotice({ dismissible = true, onConfirmed, children, className, ...rest }: CheckoutNoticeProps) {
	const t = useTranslator();
	const [outcome, setOutcome] = useState<Outcome | null>(null);

	useEffect(() => {
		const checkout = readCheckoutReturn(location.href);
		// A return from the provider's card page is confirmed by AddCardButton, which says "Card saved".
		if (checkout === null || readCardSaved(location.href) !== null) return;
		let alive = true;
		setOutcome({ state: 'confirming' });
		let confirmation = lastConfirmation;
		const first = confirmation === null || confirmation.session !== checkout.session;
		if (confirmation === null || confirmation.session !== checkout.session) {
			confirmation = { session: checkout.session, facts: getBridge().billing.confirmCheckout(checkout.session) };
			lastConfirmation = confirmation;
		}
		confirmation.facts
			.then(
				(facts) => {
					if (!alive) return;
					setOutcome({ state: 'success', planName: facts.plan?.name ?? null });
					onConfirmed?.(facts);
				},
				(error: unknown) => {
					if (alive) setOutcome({ state: 'failed', error: errorMessage(error, t, 'error.generic') });
				},
			)
			.finally(() => {
				if (!first) return;
				cleanAddress();
				void billing.refresh();
			});
		return () => {
			alive = false;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	if (!outcome) return null;
	return (
		<div className={cx('bridge-checkout-notice', className)} data-bridge-checkout-notice="" data-state={outcome.state} role={outcome.state === 'failed' ? 'alert' : 'status'} {...rest}>
			<svg className="bridge-checkout-notice-icon" width="18" height="18" viewBox="0 0 20 20" fill="none" aria-hidden="true">
				<circle cx="10" cy="10" r="9" stroke="currentColor" strokeWidth="1.6" />
				{outcome.state === 'failed' ? (
					<path d="M10 5.5v5.5M10 14v.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
				) : outcome.state === 'success' ? (
					<path d="M6 10.2l2.6 2.6L14 7.4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
				) : null}
			</svg>
			<div className="bridge-checkout-notice-body">
				{children ? (
					children(outcome)
				) : outcome.state === 'confirming' ? (
					<strong className="bridge-checkout-notice-title">{t('billing.confirmingPayment')}</strong>
				) : outcome.state === 'success' ? (
					<>
						<strong className="bridge-checkout-notice-title">{outcome.planName ? t('billing.onPlanNow', { plan: outcome.planName }) : t('billing.checkout.newPlanActive')}</strong>
						<span className="bridge-checkout-notice-text">{t('billing.checkout.wentThrough')}</span>
					</>
				) : (
					<>
						<strong className="bridge-checkout-notice-title">{t('billing.paymentNotConfirmed')}</strong>
						<span className="bridge-checkout-notice-text">
							{outcome.error} {t('billing.checkout.mayHaveGoneThrough')}
						</span>
					</>
				)}
			</div>
			{dismissible && outcome.state !== 'confirming' ? (
				<button type="button" className="bridge-checkout-notice-close" aria-label={t('billing.dismiss')} onClick={() => setOutcome(null)}>
					×
				</button>
			) : null}
		</div>
	);
}
