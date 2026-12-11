/** One metric's row in `CurrentUsage`, live from the quota store. Internal: not exported. */
import { useQuota } from '../../react/hooks.js';
import { metricName, unlimitedUsageLine, usageLine } from './quota-copy.js';

export interface UsageRowProps {
	metric: string;
	/** The app's own name for the metric, over everything else. */
	label?: string;
	/** The metric's name in Bridge, from this period's usage, when the quota read has none (a metric without a limit). */
	name?: string;
	/** What the billing facts say is used, for a metric without a limit (the quota read answers nothing for it). */
	used?: number;
}

export function UsageRow({ metric, label: own, name, used }: UsageRowProps) {
	const quota = useQuota(metric);
	// The app's word, else the name set in Bridge (the quota read's label, which is the key when there is none), else the key as words.
	const label = own ?? (quota.snapshot && quota.snapshot.label !== metric ? quota.snapshot.label : undefined) ?? name ?? metricName(metric);
	const line = quota.snapshot ? usageLine(quota.snapshot) : quota.unlimited ? unlimitedUsageLine(used) : null;
	return (
		<li className="bridge-billing-usage-row" data-bridge-usage-row={metric} data-state={line?.state ?? 'loading'} data-policy={quota.snapshot?.policy ?? (quota.unlimited ? 'none' : undefined)}>
			<div className="bridge-billing-usage-head">
				<span className="bridge-billing-usage-name">{label}</span>
				<span className="bridge-billing-usage-amount" data-bridge-usage-amount="">{line ? line.amount : '…'}</span>
			</div>
			{line && line.percent !== null ? (
				<div className="bridge-billing-usage-meter" role="progressbar" aria-label={`${label}: ${line.amount}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={line.percent}>
					<div className="bridge-billing-usage-meter-fill" style={{ width: `${line.percent}%` }}></div>
				</div>
			) : null}
			{line?.note ? (
				line.state === 'full' ? (
					<span className="bridge-billing-usage-badge" data-bridge-usage-note="">{line.note}</span>
				) : (
					<span className="bridge-billing-usage-note" data-bridge-usage-note="">{line.note}</span>
				)
			) : null}
		</li>
	);
}
