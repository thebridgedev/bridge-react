/**
 * The add-ons the app sells next to its plans (TBP-819): each with its price and Add or Remove. Add goes through the
 * payment provider as a plan change does: a checkout, or the running subscription changed and paid now (the row waits
 * for the payment). Remove takes effect at the end of the period, and the row says when it ends.
 *
 * `<BridgeBillingRoutes>` shows it on the subscription page under the current plan; `addons={false}` there leaves it
 * off. It shows nothing when the app sells no add-ons. The buttons are for people with the `billingManage` flag.
 */
import { useEffect, useMemo, useRef, useState, type HTMLAttributes } from 'react';
import { addAddon, addonPrice, addons, heldAddon, removeAddon, type Addon } from '../../core/addons.js';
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
import { formatDate, formatPrice } from './plan-format.js';

export interface AddonsProps extends HTMLAttributes<HTMLElement> {
	/** The section heading. @default 'Add-ons', in the screen's language */
	heading?: string;
}

export function Addons({ heading, className, ...rest }: AddonsProps) {
	const t = useTranslator();
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const loaded = useStore(addons);
	const list = loaded.value ?? [];
	const facts = useStore(billing).value;
	const planList = useStore(plans).value;
	const currentPlan = facts?.plan ? (planList?.find((plan) => plan.key === facts.plan?.key) ?? null) : null;

	// The add-on being added or taken off now, one at a time; an add waiting for its payment until the facts hold it.
	const [busy, setBusy] = useState<string | null>(null);
	const [confirming, setConfirming] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const stopWatching = useRef<(() => void) | undefined>(undefined);
	const busyNow = useRef<string | null>(null);

	function watch(key: string): void {
		stopWatching.current?.();
		setConfirming(key);
		stopWatching.current = watchPayment({
			refresh: async () => {
				await getBridge().billing.refresh();
				await billing.refresh();
			},
		});
	}

	useEffect(() => {
		if (confirming !== null && heldAddon(facts, confirming) !== null) {
			stopWatching.current?.();
			stopWatching.current = undefined;
			setConfirming(null);
		}
	}, [confirming, facts]);

	useEffect(() => () => stopWatching.current?.(), []);

	async function add(addon: Addon): Promise<void> {
		if (busyNow.current !== null) return;
		busyNow.current = addon.key;
		setBusy(addon.key);
		setFailure(null);
		try {
			const change = await addAddon(addon.key);
			if (change.status === 'payment_required') {
				window.location.assign(change.checkout.url);
				return;
			}
			if (change.status === 'waiting_for_payment') watch(addon.key);
			await billing.refresh();
		} catch (error) {
			setFailure(errorMessage(error, t, 'error.generic'));
		} finally {
			busyNow.current = null;
			setBusy(null);
		}
	}

	async function remove(addon: Addon): Promise<void> {
		if (busyNow.current !== null) return;
		busyNow.current = addon.key;
		setBusy(addon.key);
		setFailure(null);
		try {
			await removeAddon(addon.key);
			await billing.refresh();
		} catch (error) {
			setFailure(errorMessage(error, t, 'error.generic'));
		} finally {
			busyNow.current = null;
			setBusy(null);
		}
	}

	if (!(list.length > 0 || (loaded.value === null && loaded.error))) return null;
	return (
		<section className={cx('bridge-billing-section', className)} data-bridge-addons="" {...rest}>
			<h2 className="bridge-billing-section-heading">{heading ?? t('billing.addons.heading')}</h2>
			{loaded.value === null && loaded.error ? (
				<Alert variant="error">{errorMessage(loaded.error, t, 'error.generic')}</Alert>
			) : (
				<>
					<p className="bridge-billing-section-note">{t('billing.addons.note')}</p>
					{failure ? <Alert variant="error">{failure}</Alert> : null}
					<ul className="bridge-billing-addons">
						{list.map((addon) => {
							const held = heldAddon(facts, addon.key);
							const price = addonPrice(addon, currentPlan);
							const ends = formatDate(facts?.periodEnd);
							return (
								<li key={addon.key} className="bridge-billing-addon" data-bridge-addon-row={addon.key} data-state={confirming === addon.key ? 'confirming' : held?.endsAtPeriodEnd ? 'ending' : held ? 'added' : 'offered'}>
									<div className="bridge-billing-addon-text">
										<div className="bridge-billing-addon-name">{addon.name}</div>
										{addon.description ? <div className="bridge-billing-addon-description">{addon.description}</div> : null}
									</div>
									<div className="bridge-billing-addon-end">
										<span className="bridge-billing-addon-price" data-bridge-addon-price="">{price ? `+ ${formatPrice(price)}` : '—'}</span>
										{confirming === addon.key ? (
											<span className="bridge-billing-addon-state" role="status" data-bridge-addon-confirming="">
												<Spinner size={14} /> {t('billing.confirmingPayment')}
											</span>
										) : held?.endsAtPeriodEnd ? (
											<span className="bridge-billing-addon-state" data-bridge-addon-ends="">{ends ? t('billing.ends', { date: ends }) : t('billing.addons.endsAtPeriodEnd')}</span>
										) : held ? (
											<>
												<span className="bridge-billing-addon-state" data-state="added" data-bridge-addon-added="">{t('billing.addons.added')}</span>
												{canManage ? (
													<button type="button" className="bridge-btn-secondary" data-bridge-addon-remove="" disabled={busy !== null} onClick={() => void remove(addon)}>
														{busy === addon.key ? t('billing.addons.removing') : t('billing.addons.remove')}
													</button>
												) : null}
											</>
										) : canManage ? (
											<button type="button" className="bridge-btn-primary" data-bridge-addon-add="" disabled={busy !== null || !facts?.plan} onClick={() => void add(addon)}>
												{busy === addon.key ? t('billing.addons.adding') : t('billing.addons.add')}
											</button>
										) : null}
									</div>
								</li>
							);
						})}
					</ul>
				</>
			)}
		</section>
	);
}
