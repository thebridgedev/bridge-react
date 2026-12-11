/**
 * What the next invoice comes to so far (TBP-1221): the plan, each add-on and the usage above what is included at the
 * prices Billing charges (a deal's own prices and discounts applied), the total and the date it is made.
 *
 * ```tsx
 * <NextInvoice />
 * ```
 *
 * "Next invoice on Jan 8, 2027: about €12.00 so far, excl. tax". It moves with the usage: read again whenever a metric's
 * count changes (the same live updates as `CurrentUsage`) and on every billing change. An extra nothing prices says why:
 * "Not billed" for a hard limit, "No price set" for a metered one. Tax is in when Billing knows it; otherwise the total
 * is before tax. It shows nothing when nothing is billed, or for a person who may not read the workspace's billing. An
 * estimate, never the invoice.
 *
 * `<BridgeBillingRoutes>` shows it on the subscription page under the usage; `nextInvoice={false}` there leaves it off.
 */
import { useEffect, type HTMLAttributes } from 'react';
import { isForbidden } from '../../core/invoices.js';
import { nextInvoice, watchUsageForNextInvoice } from '../../core/next-invoice.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { nextInvoiceCopy, rowKind } from './next-invoice-copy.js';

export interface NextInvoiceProps extends HTMLAttributes<HTMLElement> {
	/** The section heading. @default 'Next invoice', in the screen's language */
	heading?: string;
	/** Each metric's name, by its key, such as `{ qr_codes: 'QR codes' }`, over the name set in Bridge. @default the metric's name in Bridge, else the key as words */
	labels?: Readonly<Record<string, string>>;
}

export function NextInvoice({ heading, labels, className, ...rest }: NextInvoiceProps) {
	const t = useTranslator();
	useEffect(() => watchUsageForNextInvoice(), []);
	const state = useStore(nextInvoice);
	// A person who may not read the workspace's billing sees nothing, even after an earlier answer.
	const copy = state.value && !isForbidden(state.error) ? nextInvoiceCopy(state.value, labels) : null;
	if (!copy) return null;
	return (
		<section className={cx('bridge-billing-section', className)} data-bridge-next-invoice="" {...rest}>
			<h2 className="bridge-billing-section-heading">{heading ?? t('billing.next.heading')}</h2>
			<p className="bridge-billing-section-note" data-bridge-next-invoice-summary="">{copy.summary}</p>
			<ul className="bridge-billing-usage">
				{copy.rows.map((row) => (
					<li key={`${row.kind}:${row.key}`} className="bridge-billing-usage-row" data-bridge-next-invoice-line={row.key} data-kind={row.kind} data-priced={row.priced}>
						<div className="bridge-billing-usage-head">
							<span className="bridge-billing-usage-name">
								{row.name} <span className="bridge-invoice-line-kind">{rowKind(row)}</span>
							</span>
							<span className="bridge-billing-usage-amount" data-bridge-next-invoice-amount="">{row.amount}</span>
						</div>
						{row.detail ? <span className="bridge-billing-usage-note" data-bridge-next-invoice-detail="">{row.detail}</span> : null}
					</li>
				))}
			</ul>
			<dl className="bridge-invoice-totals" data-bridge-next-invoice-totals="">
				{copy.dealDiscount ? (
					<div data-bridge-next-invoice-deal-discount="">
						<dt>{t('billing.dealDiscount')}</dt>
						<dd>{copy.dealDiscount}</dd>
					</div>
				) : null}
				{copy.tax ? (
					<>
						<div>
							<dt>{t('billing.subtotal')}</dt>
							<dd>{copy.subtotal}</dd>
						</div>
						<div data-bridge-next-invoice-tax="">
							<dt>{copy.tax.label}</dt>
							<dd>{copy.tax.amount}</dd>
						</div>
					</>
				) : null}
				<div className="bridge-invoice-total" data-bridge-next-invoice-total="">
					<dt>
						{t('billing.next.totalSoFar')}
						{copy.taxNote ? (
							<>
								<span className="bridge-billing-sr-only">, </span> <span className="bridge-invoice-line-kind">{copy.taxNote}</span>
							</>
						) : null}
					</dt>
					<dd>{copy.total}</dd>
				</div>
			</dl>
		</section>
	);
}
