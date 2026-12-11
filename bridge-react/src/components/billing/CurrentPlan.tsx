/**
 * The current-plan box: the plan, when it renews or ends, and what is on its way, so nothing about a change is left to
 * a message that goes away.
 *
 * - a downgrade that waits for the end of the period: "Pro until 24 Dec 2026, then Free", with a button to keep the plan;
 * - an upgrade that waits for its payment: "Upgrading to Mega…" with a spinner until the payment is confirmed (read
 *   again from Bridge every few seconds, and at once on a live update), then "You're on Mega now"; when the bank wants
 *   the payer to confirm, or the payment fails, it says so and gives one button;
 * - everything else: the plan's name, its status and its renewal or end date.
 *
 * `<BridgeBillingRoutes>` shows it on the subscription page. Facts only: the buttons are for people with the
 * `billingManage` flag.
 */
import { useEffect, useMemo, useRef, useState, type HTMLAttributes } from 'react';
import { bridgeClient, getBridge } from '../../core/client.js';
import { canManageBilling } from '../../core/flags.js';
import { errorMessage } from '../../core/i18n.js';
import { watchPayment } from '../../core/payment-watch.js';
import { billing, plans } from '../../core/stores.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { BillingPortalButton } from './BillingPortalButton.js';
import { formatDate, subscriptionMeta } from './plan-format.js';
import { SubscriptionStatus } from './SubscriptionStatus.js';

export type CurrentPlanProps = HTMLAttributes<HTMLDivElement>;

/** After this long a payment still not confirmed is probably waiting for the payer's bank. */
const SLOW_MS = 45_000;

export function CurrentPlan({ className, ...rest }: CurrentPlanProps) {
	const t = useTranslator();
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const facts = useStore(billing).value;
	const planList = useStore(plans).value;
	const nameOf = (key: string): string => planList?.find((p) => p.key === key)?.name ?? key;

	const scheduled = facts?.waiting?.waitsFor === 'period_end' && facts.plan !== null ? facts.waiting : null;
	const upgrading = facts?.waiting?.waitsFor === 'payment' && facts.plan !== null ? facts.waiting : null;
	const paymentFailed = facts !== null && (facts.access === 'payment_due' || facts.status === 'past_due');
	const meta = scheduled ? '' : subscriptionMeta(facts);
	const until = scheduled ? formatDate(facts?.waiting?.at ?? facts?.periodEnd) : null;

	const [keeping, setKeeping] = useState(false);
	const [keepError, setKeepError] = useState<string | null>(null);

	async function keep(): Promise<void> {
		if (!facts?.plan || keeping) return;
		setKeeping(true);
		setKeepError(null);
		try {
			await getBridge().billing.keepPlan(facts.plan.key);
			await billing.refresh();
		} catch (error) {
			setKeepError(errorMessage(error, t, 'error.generic'));
		} finally {
			setKeeping(false);
		}
	}

	// An upgrade waiting for its payment: what it was, to say "You're on Mega now" when it arrives.
	const waitingFor = useRef<string | null>(null);
	const [slow, setSlow] = useState(false);
	const [arrived, setArrived] = useState<string | null>(null);
	const stopPolling = useRef<(() => void) | undefined>(undefined);
	const slowTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

	function stopWatching(): void {
		stopPolling.current?.();
		clearTimeout(slowTimer.current);
		stopPolling.current = undefined;
		slowTimer.current = undefined;
	}

	// Read the facts again from Bridge (which asks the payment provider) while a payment is awaited: a live update moves it
	// at once when there is one, and this catches the payment when live updates are off. Every 4 seconds for the first two
	// minutes, then every 30, and nothing while the tab is hidden (read once when it is shown again).
	function watch(): void {
		stopWatching();
		setSlow(false);
		slowTimer.current = setTimeout(() => setSlow(true), SLOW_MS);
		stopPolling.current = watchPayment({
			refresh: async () => {
				await getBridge().billing.refresh();
				await billing.refresh();
			},
		});
	}

	const target = upgrading?.plan ?? null;
	useEffect(() => {
		if (target === waitingFor.current) return;
		const was = waitingFor.current;
		waitingFor.current = target;
		if (target !== null) {
			setArrived(null);
			watch();
			return;
		}
		stopWatching();
		setSlow(false);
		if (was !== null && facts?.plan?.key === was) setArrived(nameOf(was));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [target, facts]);

	useEffect(() => stopWatching, []);

	return (
		<div className={cx('bridge-billing-summary', className)} data-bridge-billing-summary="" data-change={scheduled ? 'scheduled' : upgrading ? 'upgrading' : arrived ? 'arrived' : 'none'} {...rest}>
			<div className="bridge-billing-summary-plan">
				<span className="bridge-billing-label">{t('billing.current.label')}</span>
				<SubscriptionStatus className="bridge-billing-summary-status" />
				{scheduled && facts?.plan ? (
					<span className="bridge-billing-summary-meta" data-bridge-billing-scheduled="">
						{until ? t('billing.current.scheduledUntil', { plan: facts.plan.name, date: until, next: nameOf(scheduled.plan) }) : t('billing.current.scheduled', { plan: facts.plan.name, next: nameOf(scheduled.plan) })}
					</span>
				) : meta ? (
					<span className="bridge-billing-summary-meta" data-bridge-billing-meta="">{meta}</span>
				) : null}
			</div>
			<div className="bridge-billing-summary-actions">
				{scheduled && facts?.plan && canManage ? (
					<button type="button" className="bridge-btn-secondary" data-bridge-billing-keep="" disabled={keeping} onClick={() => void keep()}>
						{keeping ? t('billing.current.keeping') : t('billing.current.keep', { plan: facts.plan.name })}
					</button>
				) : null}
				<BillingPortalButton />
			</div>

			{keepError ? (
				<Alert className="bridge-billing-summary-note" variant="error">
					{keepError}
				</Alert>
			) : null}

			{upgrading ? (
				paymentFailed ? (
					<div className="bridge-billing-summary-change" data-bridge-billing-upgrade="" data-state="failed" role="alert">
						<div>
							<strong>{t('billing.current.paymentFailed', { plan: nameOf(upgrading.plan) })}</strong>
							<span>{canManage ? t('billing.current.updateCardToFinish') : t('billing.current.askOwnerCard')}</span>
						</div>
						<BillingPortalButton label={t('billing.updateCard')} />
					</div>
				) : (
					<div className="bridge-billing-summary-change" data-bridge-billing-upgrade="" data-state={slow ? 'slow' : 'confirming'} role="status">
						<Spinner size={18} />
						<div>
							<strong>{t('billing.current.upgrading', { plan: nameOf(upgrading.plan) })}</strong>
							{slow ? <span>{t('billing.current.slow')}</span> : null}
						</div>
						{slow ? <BillingPortalButton label={t('billing.current.confirmPayment')} /> : null}
					</div>
				)
			) : arrived ? (
				<div className="bridge-billing-summary-change" data-bridge-billing-upgrade="" data-state="done" role="status">
					<div>
						<strong>{t('billing.onPlanNow', { plan: arrived })}</strong>
					</div>
					<button type="button" className="bridge-checkout-notice-close" aria-label={t('billing.dismiss')} onClick={() => setArrived(null)}>
						×
					</button>
				</div>
			) : null}
		</div>
	);
}
