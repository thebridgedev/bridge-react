/**
 * A banner for one metric nearing or at its plan limit:
 *
 * ```tsx
 * <QuotaBanner metric="projects" label="Projects" />
 * ```
 *
 * Renders nothing while the metric has no limit or is below 80% of it. It moves by itself: Bridge's quota notices read
 * the numbers again. It shows numbers only and blocks nothing: whether something is allowed is a flag. A person with
 * the `billingManage` flag gets an Upgrade link; anyone else is told to contact the workspace owner. A metered limit
 * shows the overage instead of a warning.
 */
import type { QuotaSnapshot } from '@nebulr-group/bridge-auth-core';
import { useMemo, type HTMLAttributes, type MouseEvent } from 'react';
import { bridgeClient, peekConfig } from '../../core/client.js';
import { canManageBilling } from '../../core/flags.js';
import { cx } from '../../react/cx.js';
import { useQuota, useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { quotaBannerCopy, quotaBannerState } from './quota-copy.js';

export interface QuotaBannerProps extends HTMLAttributes<HTMLDivElement> {
	/** The metric to watch, such as `projects`. */
	metric: string;
	/** The metric's name in the copy. @default the metric key */
	label?: string;
	/** Where Upgrade goes. @default the subscription page */
	actionHref?: string;
	/** Replaces Upgrade's navigation. */
	onActionClick?: (snapshot: QuotaSnapshot) => void;
}

export function QuotaBanner({ metric, label, actionHref, onActionClick, className, ...rest }: QuotaBannerProps) {
	const t = useTranslator();
	const base = peekConfig()?.billingBase ?? '/subscription';
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const quota = useQuota(metric);

	const snapshot = quota.snapshot;
	const state = quotaBannerState(snapshot);
	const critical = state === 'critical' || state === 'reached' || state === 'over';
	const name = label ?? snapshot?.label ?? metric;
	const percent = snapshot && snapshot.limit > 0 ? Math.min(100, Math.round((snapshot.used / snapshot.limit) * 100)) : 0;
	const href = actionHref ?? (base || '/');
	const copy = quotaBannerCopy(snapshot, canManage, name);

	function handleAction(event: MouseEvent<HTMLAnchorElement>) {
		if (!onActionClick || !snapshot) return;
		event.preventDefault();
		onActionClick(snapshot);
	}

	if (state === 'hidden' || !snapshot) return null;
	return (
		<div
			className={cx('bridge-quota-banner', className)}
			data-bridge-quota-banner=""
			data-metric={metric}
			data-state={state}
			data-severity={critical ? 'critical' : 'warn'}
			role={critical ? 'alert' : 'status'}
			aria-live={critical ? 'assertive' : 'polite'}
			aria-label={t('billing.quota.aria', { name, percent })}
			{...rest}
		>
			<div className="bqb-content">
				<strong className="bqb-title">{copy.title}</strong>
				<span className="bqb-body">{copy.body}</span>
				{snapshot.limit > 0 ? (
					<div className="bqb-meter" aria-hidden="true">
						<div className="bqb-meter-fill" style={{ width: `${percent}%` }}></div>
					</div>
				) : null}
			</div>
			{copy.cta && canManage ? (
				<a className="bqb-cta" href={href} data-bridge-quota-banner-cta="" onClick={handleAction}>
					{copy.cta}
				</a>
			) : null}
		</div>
	);
}
