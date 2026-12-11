/**
 * `<QuotaGate metric="tickets">`: the action inside is disabled once the workspace is at its plan's hard limit, and an
 * upgrade prompt shows beside it.
 *
 * ```tsx
 * <QuotaGate metric="tickets" atLimit={(quota) => <>{quota.used} of {quota.limit} tickets used. <a href="/subscription">Upgrade</a></>}>
 *   <button onClick={createTicket}>New ticket</button>
 * </QuotaGate>
 * ```
 *
 * Disabling is a `<fieldset disabled>` around the children, so every button, input, select and textarea inside is
 * disabled natively and announced as such, with no props to thread through your markup. Links are not form controls:
 * put a link's action behind a button.
 *
 * Never disables on "don't know yet": while the quota is loading, the plan sets no limit on the metric, or the limit is
 * metered (it bills the overage instead of blocking), the children are enabled. Only a known hard limit with nothing
 * left disables them.
 *
 * Decoration only. Your server refuses the write; this saves the person a click that would be refused.
 */
import type { ReactNode } from 'react';
import { peekConfig } from '../../core/client.js';
import type { QuotaState } from '../../core/quota.js';
import { useQuota } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';

export interface QuotaGateProps {
	/** The metric's key, such as `tickets`. */
	metric: string;
	/** The action or actions to disable at the limit. */
	children: ReactNode;
	/** What to show at the limit instead of the default line. Receives the live quota. */
	atLimit?: (quota: QuotaState) => ReactNode;
	/** Class on the wrapper (bridge-svelte's `class`). */
	className?: string;
}

export function QuotaGate({ metric, children, atLimit, className = '' }: QuotaGateProps) {
	const t = useTranslator();
	const quota = useQuota(metric);
	const base = peekConfig()?.billingBase ?? '/subscription';

	// 'loading' | 'unlimited' | 'metered' | 'available' | 'at-limit'
	let gateState: string;
	if (quota.loading) gateState = 'loading';
	else if (quota.unlimited) gateState = 'unlimited';
	else if (quota.snapshot?.policy === 'metered') gateState = 'metered';
	else {
		const atCap = (quota.remaining !== null && quota.remaining <= 0) || (quota.used !== null && quota.limit !== null && quota.used >= quota.limit);
		gateState = atCap ? 'at-limit' : 'available';
	}
	const blocked = gateState === 'at-limit';

	return (
		<div className={`bridge-quota-gate ${className}`.trim()} data-bridge-quota-gate="" data-metric={metric} data-state={gateState}>
			<fieldset disabled={blocked} className="bridge-quota-gate-controls" style={{ display: 'contents' }}>
				{children}
			</fieldset>
			{blocked ? (
				<div className="bridge-quota-gate-limit" data-bridge-quota-gate-limit="" role="status">
					{atLimit ? (
						atLimit(quota)
					) : (
						<>
							{t('billing.quota.gateUsedAll', { limit: quota.limit?.toLocaleString() ?? '', metric })} <a href={base || '/'}>{t('billing.upgrade')}</a>
						</>
					)}
				</div>
			) : null}
		</div>
	);
}
