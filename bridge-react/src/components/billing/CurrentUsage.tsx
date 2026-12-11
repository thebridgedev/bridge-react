/**
 * This period's usage of each metric the plan counts (TBP-1208): what is used, what the plan includes, a bar, and for a
 * metered metric what the extra comes to on the next invoice ("1 extra · $1.00 on the next invoice"). A hard limit shows
 * "4 of 5" without a price.
 *
 * ```tsx
 * <CurrentUsage labels={{ qr_codes: 'QR codes' }} />
 * ```
 *
 * Each metric shows by its name in Bridge (`bridge metric set <key> --name`); `labels` names it in the app's own words
 * instead, and a metric without a name shows its key as words. The rows move by themselves, with the same live updates
 * as `QuotaBanner`. It shows nothing when the plan counts nothing, or for a person who may not read the workspace's
 * billing. Numbers only, never a gate.
 *
 * `<BridgeBillingRoutes>` shows it on the subscription page under the current plan; `usage={false}` there leaves it off.
 */
import type { HTMLAttributes } from 'react';
import { billing, usage } from '../../core/stores.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { formatDate } from './plan-format.js';
import { UsageRow } from './UsageRow.js';

export interface CurrentUsageProps extends HTMLAttributes<HTMLElement> {
	/** The section heading. @default 'Usage', in the screen's language */
	heading?: string;
	/** Each metric's name, by its key, such as `{ qr_codes: 'QR codes' }`, over the name set in Bridge. @default the metric's name in Bridge, else the key as words */
	labels?: Readonly<Record<string, string>>;
}

export function CurrentUsage({ heading, labels, className, ...rest }: CurrentUsageProps) {
	const t = useTranslator();
	const facts = useStore(billing).value;
	const usageNow = useStore(usage).value;
	// The names the developer gave the metrics in Bridge, from this period's usage (for a metric without a limit, whose quota
	// read answers nothing).
	const names = Object.fromEntries(
		(usageNow?.metrics ?? []).flatMap((each) => {
			const name = (each as { name?: unknown }).name;
			return typeof name === 'string' && name !== '' ? [[each.metric, name]] : [];
		}),
	) as Record<string, string>;
	const metrics = facts ? Object.keys(facts.limits ?? {}).sort((a, b) => a.localeCompare(b)) : [];
	const start = formatDate(facts?.periodStart);
	const end = formatDate(facts?.periodEnd);
	const period = start && end ? t('billing.usage.period', { start, end }) : null;

	if (!facts || metrics.length === 0) return null;
	return (
		<section className={cx('bridge-billing-section', className)} data-bridge-usage="" {...rest}>
			<h2 className="bridge-billing-section-heading">{heading ?? t('billing.usage.heading')}</h2>
			{period ? <p className="bridge-billing-section-note" data-bridge-usage-period="">{period}</p> : null}
			<ul className="bridge-billing-usage">
				{metrics.map((metric) => (
					<UsageRow key={metric} metric={metric} label={labels?.[metric]} name={names[metric]} used={facts.usage?.[metric]} />
				))}
			</ul>
		</section>
	);
}
