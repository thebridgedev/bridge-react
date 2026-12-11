/**
 * The plans on offer, as cards, with an interval switch (Monthly / Yearly) when the plans have more than one. Choosing a
 * plan changes it, or sends the person to checkout when it needs a payment method; switching from a paid plan asks to
 * confirm first.
 *
 * Only a person with the `billingManage` flag may choose. Anyone else sees the plans with the buttons off and a note to
 * ask the workspace owner.
 *
 * `planCard` replaces a whole card; `planDescription` and `planFooter` replace parts of the default one.
 */
import type { Plan, PlanChange, Price } from '@nebulr-group/bridge-auth-core';
import { useEffect, useMemo, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { bridgeClient, getBridge } from '../../core/client.js';
import { canManageBilling } from '../../core/flags.js';
import { errorMessage, type BridgeMessageKey } from '../../core/i18n.js';
import { billing, flagsStatus, plans } from '../../core/stores.js';
import { keep, textParts } from '../../core/text-parts.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { BillingPortalButton } from './BillingPortalButton.js';
import { formatAmount, formatDate, formatPrice, intervalSuffix, isFreePick, minAmount, pickKind, pickLabel, planFeatures, trialDays } from './plan-format.js';

/** What `planCard` gets: `prices` is the plan's full price list; `interval` is the selected one. */
export interface PlanCardContext {
	readonly plan: Plan;
	readonly prices: readonly Price[];
	readonly isCurrent: boolean;
	readonly interval: string;
	readonly canChoose: boolean;
	readonly onPick: (price?: Price) => void;
}

export interface PlanPickerProps extends HTMLAttributes<HTMLDivElement> {
	/** A heading above the plans, beside the interval switch. */
	heading?: string;
	/** The interval selected at first, when the plans offer it. @default 'year' */
	defaultInterval?: string;
	/** Called after the plan changed here (not when the person is sent to checkout). */
	onChanged?: (detail: { plan: Plan; change: PlanChange }) => void;
	/** Replaces a whole card. `prices` is the plan's full price list; `interval` is the selected one. */
	planCard?: (context: PlanCardContext) => ReactNode;
	/** Replaces the default card's description. */
	planDescription?: (context: { plan: Plan; isCurrent: boolean }) => ReactNode;
	/** Rendered at the bottom of the default card. */
	planFooter?: (context: { plan: Plan; isCurrent: boolean }) => ReactNode;
	emptyState?: ReactNode;
	loadingState?: ReactNode;
}

const INTERVAL_ORDER = ['day', 'week', 'month', 'year'];
const INTERVAL_LABELS: Record<string, BridgeMessageKey> = {
	day: 'billing.interval.day',
	week: 'billing.interval.week',
	month: 'billing.interval.month',
	year: 'billing.interval.year',
};
const NOT_AVAILABLE: Record<string, BridgeMessageKey> = {
	day: 'billing.plans.notAvailable.day',
	week: 'billing.plans.notAvailable.week',
	month: 'billing.plans.notAvailable.month',
	year: 'billing.plans.notAvailable.year',
};

export function PlanPicker({ heading, defaultInterval = 'year', onChanged, planCard, planDescription, planFooter, emptyState, loadingState, className, ...rest }: PlanPickerProps) {
	const t = useTranslator();
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const plansState = useStore(plans);
	const facts = useStore(billing).value;
	const status = useStore(flagsStatus);

	const [picking, setPicking] = useState(false);
	const pickingNow = useRef(false);
	const [pickError, setPickError] = useState<string | null>(null);
	const [successNotice, setSuccessNotice] = useState<string | null>(null);
	const successTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const [confirmTarget, setConfirmTarget] = useState<{ plan: Plan; price: Price | undefined } | null>(null);
	const [confirmBusy, setConfirmBusy] = useState(false);
	const [confirmError, setConfirmError] = useState<string | null>(null);
	const [retrying, setRetrying] = useState(false);
	const [intervalOverride, setIntervalOverride] = useState<string | null>(null);

	const currentKey = facts?.plan?.key ?? null;
	const loading = plansState.value === null && plansState.error === null;
	const loadError = plansState.value === null && plansState.error !== null ? errorMessage(plansState.error, t, 'error.generic') : null;
	// The person who created this workspace had used the app's free plans or trials per person: no free plan and no trial.
	const freeUsed = facts?.freeUsed === true;
	const list = (plansState.value ?? []).filter((p) => (!p.archived || p.key === currentKey) && (!freeUsed || p.key === currentKey || minAmount(p) > 0));
	const flagsKnown = status === 'ready' || status === 'error';
	// A change on its way, shown on the plan it is for, so it never rests on a message that goes away.
	const waiting = facts?.waiting ?? null;
	const startsAt = waiting?.waitsFor === 'period_end' ? formatDate(waiting.at ?? facts?.periodEnd) : null;

	let uiState: string;
	if (!facts) uiState = 'idle';
	else if (facts.access === 'payment_due' || facts.status === 'past_due') uiState = 'payment-failed';
	else if (facts.plan === null || facts.access === 'needs_plan') uiState = 'select-plan';
	else if (facts.status === 'trialing') uiState = 'trial';
	else uiState = 'active';

	// Intervals any paid price is offered in, in a stable order.
	const found = list.flatMap((plan) => plan.prices.filter((p) => p.amount > 0 && p.interval).map((p) => p.interval as string));
	const others = found.filter((i, at) => !INTERVAL_ORDER.includes(i) && found.indexOf(i) === at);
	const availableIntervals = [...INTERVAL_ORDER.filter((i) => found.includes(i)), ...others];
	const showIntervalTabs = availableIntervals.length >= 2;
	const selectedInterval =
		intervalOverride && availableIntervals.includes(intervalOverride) ? intervalOverride : availableIntervals.includes(defaultInterval) ? defaultInterval : (availableIntervals[0] ?? defaultInterval);

	// Cheapest first, by each plan's cheapest price in any interval, so cards stay put on a tab switch.
	const sortedPlans = [...list].sort((a, b) => minAmount(a) - minAmount(b));
	const currentPlan = list.find((p) => p.key === currentKey) ?? null;
	const currentPlanName = currentPlan?.name ?? facts?.plan?.name ?? t('billing.plans.yourCurrentPlan');

	function intervalLabel(interval: string): string {
		const key = INTERVAL_LABELS[interval];
		return key === undefined ? interval.charAt(0).toUpperCase() + interval.slice(1) : t(key);
	}

	/** "Not available monthly": a plan without a price in the selected interval. */
	function notAvailable(interval: string): string {
		const key = NOT_AVAILABLE[interval];
		return key === undefined ? t('billing.plans.notAvailable', { interval: intervalLabel(interval).toLowerCase() }) : t(key);
	}

	/** "Switch from <current> to <new> (price).", with the two plan names in bold wherever the language puts them. */
	const confirmParts = confirmTarget ? textParts(t('billing.plans.confirmBody', { ...keep(['current', 'plan']), price: formatPrice(confirmTarget.price) }), ['current', 'plan']) : [];

	// The prices a card shows under the selected interval: one button each. A free or interval-less price shows under every tab.
	function pricesForInterval(plan: Plan): Price[] {
		const exact = plan.prices.filter((p) => p.interval === selectedInterval);
		if (exact.length > 0) return exact;
		const unbound = plan.prices.filter((p) => !p.interval);
		if (unbound.length > 0) return unbound;
		const free = plan.prices.find((p) => p.amount === 0);
		return free ? [free] : [];
	}

	function changeNotice(plan: Plan, price: Price | undefined): string {
		return t('billing.plans.changed', { plan: plan.name, price: formatPrice(price) });
	}

	function showSuccess(message: string): void {
		setSuccessNotice(message);
		clearTimeout(successTimer.current);
		successTimer.current = setTimeout(() => setSuccessNotice(null), 6000);
	}

	useEffect(() => () => clearTimeout(successTimer.current), []);

	/** Chooses the plan. True when the person is on their way to checkout. */
	async function choose(plan: Plan, price: Price | undefined): Promise<boolean> {
		const change = await getBridge().billing.choosePlan({
			plan: plan.key,
			...(price ? { currency: price.currency } : {}),
			...(price?.interval ? { interval: price.interval } : {}),
		});
		if (change.status === 'payment_required') {
			window.location.assign(change.checkout.url);
			return true;
		}
		await billing.refresh();
		// A change that waits (for the end of the period, or for its payment) is shown where it belongs, in the current-plan
		// box and on the plan's card, and stays there; only a change that is done gets a message that goes away.
		if (change.status === 'changed') showSuccess(changeNotice(plan, price));
		onChanged?.({ plan, change });
		return false;
	}

	// Switching away from a paid plan happens without checkout, so it is confirmed first.
	function needsConfirm(plan: Plan, price: Price | undefined): boolean {
		return !isFreePick(plan, price) && currentPlan !== null && currentPlan.key !== plan.key && minAmount(currentPlan) > 0;
	}

	async function handlePick(plan: Plan, price?: Price): Promise<void> {
		if (!canManage || pickingNow.current) return;
		setPickError(null);
		if (needsConfirm(plan, price)) {
			setConfirmTarget({ plan, price });
			setConfirmError(null);
			return;
		}
		pickingNow.current = true;
		setPicking(true);
		let leaving = false;
		try {
			leaving = await choose(plan, price);
		} catch (error) {
			setPickError(errorMessage(error, t, 'error.generic'));
		} finally {
			if (!leaving) {
				pickingNow.current = false;
				setPicking(false);
			}
		}
	}

	async function confirmPlanChange(): Promise<void> {
		if (!confirmTarget) return;
		const { plan, price } = confirmTarget;
		setConfirmBusy(true);
		setConfirmError(null);
		let leaving = false;
		try {
			leaving = await choose(plan, price);
			setConfirmTarget(null);
		} catch (error) {
			setConfirmError(errorMessage(error, t, 'error.generic'));
		} finally {
			if (!leaving) setConfirmBusy(false);
		}
	}

	async function retryPlans(): Promise<void> {
		setRetrying(true);
		try {
			await plans.refresh();
		} finally {
			setRetrying(false);
		}
	}

	const intervalTabs = (
		<div className="bridge-plan-interval-tabs" data-bridge-plan-interval-tabs="" role="group" aria-label={t('billing.plans.intervals')}>
			{availableIntervals.map((interval) => (
				<button key={interval} type="button" className="bridge-plan-interval-tab" data-active={interval === selectedInterval} aria-pressed={interval === selectedInterval} onClick={() => setIntervalOverride(interval)}>
					{intervalLabel(interval)}
				</button>
			))}
		</div>
	);

	function card(plan: Plan) {
		const isCurrent = plan.key === currentKey;
		const onPick = (price?: Price) => void handlePick(plan, price);
		const visiblePrices = pricesForInterval(plan);
		const kind = pickKind(plan, currentPlan);
		const days = freeUsed ? null : trialDays(plan);
		const features = planFeatures(plan);
		const isScheduled = waiting?.waitsFor === 'period_end' && waiting.plan === plan.key;
		const isUpgrading = waiting?.waitsFor === 'payment' && facts?.plan != null && waiting.plan === plan.key;
		const buttonClass = `${kind === 'current' || kind === 'switch' ? 'bridge-btn-secondary' : 'bridge-btn-primary'} bridge-plan-select-btn`;
		const off = isCurrent || isScheduled || isUpgrading || picking || !canManage;
		const label = isScheduled ? t('billing.plans.scheduled') : isUpgrading ? t('billing.plans.upgrading') : pickLabel(kind, plan);

		if (planCard) return <PlanCardSlot key={plan.key}>{planCard({ plan, prices: plan.prices, isCurrent, interval: selectedInterval, canChoose: canManage, onPick })}</PlanCardSlot>;
		return (
			<div key={plan.key} data-bridge-plan-card="" data-plan={plan.key} data-current={isCurrent} data-trial={days !== null} data-pick={kind} data-scheduled={isScheduled} data-upgrading={isUpgrading} className="bridge-plan-card">
				{isCurrent ? (
					<span className="bridge-plan-current-flag" data-bridge-plan-current-flag="">{t('billing.plans.yourPlan')}</span>
				) : isScheduled ? (
					<span className="bridge-plan-current-flag" data-bridge-plan-scheduled-flag="">{startsAt ? t('billing.plans.starts', { date: startsAt }) : t('billing.plans.startsNextPeriod')}</span>
				) : null}
				<div className="bridge-plan-card-header">
					<h3 className="bridge-plan-name">{plan.name}</h3>
					{days !== null ? <span className="bridge-plan-trial-badge">{t('billing.plans.trialDays', { days })}</span> : null}
				</div>

				{visiblePrices[0] ? (
					<div className="bridge-plan-price" data-bridge-plan-price="">
						<span className="bridge-plan-price-amount">{formatAmount(visiblePrices[0].amount, visiblePrices[0].currency)}</span>
						<span className="bridge-plan-price-interval">{intervalSuffix(visiblePrices[0])}</span>
					</div>
				) : plan.free ? (
					<div className="bridge-plan-price" data-bridge-plan-price="">
						<span className="bridge-plan-price-amount">{t('billing.free')}</span>
					</div>
				) : null}

				{planDescription ? planDescription({ plan, isCurrent }) : plan.description ? <p className="bridge-plan-description">{plan.description}</p> : null}

				{features.length > 0 ? (
					<ul className="bridge-plan-features" data-bridge-plan-features="" aria-label={t('billing.plans.included', { plan: plan.name })}>
						{features.map((feature) => (
							<li key={feature.key} className="bridge-plan-feature" data-feature={feature.key}>
								<svg className="bridge-plan-feature-check" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
									<path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
								</svg>
								<span>{feature.name}</span>
							</li>
						))}
					</ul>
				) : null}

				<div className="bridge-plan-prices">
					{visiblePrices.map((price) => (
						<button key={`${price.interval ?? ''}:${price.currency}`} className={buttonClass} disabled={off} onClick={() => onPick(price)}>
							{label}
							{visiblePrices.length > 1 && !isCurrent ? ` · ${formatAmount(price.amount, price.currency)}` : null}
						</button>
					))}

					{plan.prices.length === 0 ? (
						<button className={buttonClass} disabled={off} onClick={() => onPick()}>
							{label}
						</button>
					) : visiblePrices.length === 0 ? (
						<p className="bridge-plan-unavailable" data-bridge-plan-unavailable="">{notAvailable(selectedInterval)}</p>
					) : null}
				</div>

				{planFooter ? planFooter({ plan, isCurrent }) : null}
			</div>
		);
	}

	return (
		<div className={className} data-bridge-plan-selector="" data-loading={loading || picking} data-state={uiState} data-can-manage={canManage} {...rest}>
			{loading ? (
				loadingState !== undefined && loadingState !== null ? (
					loadingState
				) : (
					<div className="bridge-plan-loading">
						<Spinner />
					</div>
				)
			) : loadError ? (
				<>
					<Alert variant="error">{loadError}</Alert>
					<div className="bridge-plan-empty" data-bridge-plan-empty="">
						<button type="button" className="bridge-btn-primary" onClick={() => void retryPlans()} disabled={retrying}>
							{retrying ? t('billing.loading') : t('billing.plans.retry')}
						</button>
					</div>
				</>
			) : (
				<>
					{pickError ? <Alert variant="error">{pickError}</Alert> : null}

					{successNotice ? (
						<div className="bridge-plan-success" data-bridge-plan-success="" role="status">
							<Alert variant="success">{successNotice}</Alert>
						</div>
					) : null}

					{uiState === 'payment-failed' ? (
						<div data-bridge-plan-payment-failed="" className="bridge-plan-payment-failed">
							<Alert variant="error">{canManage ? t('billing.plans.paymentFailed') : t('billing.plans.paymentFailedAskOwner')}</Alert>
							<BillingPortalButton className="bridge-plan-portal-btn" />
						</div>
					) : null}

					{list.length === 0 ? (
						emptyState !== undefined && emptyState !== null ? (
							emptyState
						) : (
							<div className="bridge-plan-empty" data-bridge-plan-empty="">
								<p>{t('billing.plans.empty')}</p>
							</div>
						)
					) : (
						<>
							{heading ? (
								<div className="bridge-plan-head" data-bridge-plan-head="">
									<h2 className="bridge-plan-heading">{heading}</h2>
									{showIntervalTabs ? intervalTabs : null}
								</div>
							) : showIntervalTabs ? (
								intervalTabs
							) : null}

							{freeUsed && currentKey === null ? <p className="bridge-plan-manage-note" data-bridge-plan-free-used="">{t('billing.plans.freeUsed')}</p> : null}
							{flagsKnown && !canManage ? <p className="bridge-plan-manage-note" data-bridge-plan-manage-note="">{t('billing.plans.askOwner')}</p> : null}

							<div className="bridge-plan-cards" data-bridge-plan-cards="">
								{sortedPlans.map(card)}
							</div>
						</>
					)}
				</>
			)}

			{confirmTarget ? (
				<div className="bridge-plan-confirm-backdrop" data-bridge-plan-confirm="" role="dialog" aria-modal="true" aria-labelledby="bridge-plan-confirm-title" tabIndex={-1}>
					<div className="bridge-plan-confirm">
						<h3 id="bridge-plan-confirm-title" className="bridge-plan-confirm-title">{t('billing.plans.confirmTitle')}</h3>
						<p className="bridge-plan-confirm-body">
							{confirmParts.map((part, i) => ('text' in part ? part.text : <strong key={i}>{part.value === 'current' ? currentPlanName : confirmTarget.plan.name}</strong>))}
						</p>
						<p className="bridge-plan-confirm-note">{t('billing.plans.confirmNote')}</p>
						{confirmError ? <Alert variant="error">{confirmError}</Alert> : null}
						<div className="bridge-plan-confirm-actions">
							<button type="button" className="bridge-btn-secondary" disabled={confirmBusy} onClick={() => setConfirmTarget(null)}>
								{t('billing.cancel')}
							</button>
							<button type="button" className="bridge-btn-primary" data-bridge-plan-confirm-btn="" disabled={confirmBusy} onClick={() => void confirmPlanChange()}>
								{confirmBusy ? t('billing.plans.switching') : t('billing.plans.confirmChange')}
							</button>
						</div>
					</div>
				</div>
			) : null}
		</div>
	);
}

/** Keys a card the app drew, so React keeps each in place. */
function PlanCardSlot({ children }: { children: ReactNode }) {
	return <>{children}</>;
}
