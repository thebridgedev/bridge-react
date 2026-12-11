/**
 * The workspace's plan name and a status badge (trial, active, past due, ending, canceled), from the billing facts. It
 * follows plan changes on its own: the facts are fetched again on every billing change.
 */
import type { HTMLAttributes } from 'react';
import { errorMessage } from '../../core/i18n.js';
import { billing } from '../../core/stores.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { statusBadge } from './plan-format.js';

export type SubscriptionStatusProps = HTMLAttributes<HTMLSpanElement>;

export function SubscriptionStatus({ className, ...rest }: SubscriptionStatusProps) {
	const t = useTranslator();
	const state = useStore(billing);
	const facts = state.value;
	const view = facts ? (facts.plan ? 'plan' : 'empty') : state.error ? 'error' : 'loading';
	const badge = facts ? statusBadge(facts) : null;
	return (
		<span className={cx('bridge-subscription-status', className)} data-bridge-subscription-status="" data-state={view} data-status={facts?.status} {...rest}>
			{view === 'loading' ? (
				<span className="bss-loading">{t('billing.loading')}</span>
			) : view === 'error' ? (
				<span className="bss-error" title={errorMessage(state.error, t, 'error.generic')}>{t('billing.status.unavailable')}</span>
			) : facts?.plan ? (
				<>
					<span className="bss-plan">{facts.plan.name}</span>
					{badge ? <span className="bss-badge" data-status={badge.status}>{badge.label}</span> : null}
				</>
			) : (
				<span className="bss-empty">{t('billing.status.none')}</span>
			)}
		</span>
	);
}
