/**
 * The workspace's invoices (TBP-1016): number, period, amount and status, newest first. A row opens the invoice the
 * issuing system made (its own page, in a new tab) when there is one, and otherwise the printable billing details of
 * that period, at `<billing base>/invoices/<id>`.
 *
 * `<BridgeBillingRoutes>` shows it on the subscription page. It shows nothing for a person who may not read the
 * workspace's billing.
 */
import type { HTMLAttributes } from 'react';
import { peekConfig } from '../../core/client.js';
import { errorMessage } from '../../core/i18n.js';
import { invoices, invoiceStatusLabel, isForbidden, type InvoiceBasis } from '../../core/invoices.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { formatAmount, formatDate } from './plan-format.js';

export interface InvoicesProps extends HTMLAttributes<HTMLElement> {
	/** The section heading. @default 'Invoices', in the screen's language */
	heading?: string;
}

function period(invoice: InvoiceBasis): string {
	const start = formatDate(invoice.period.start);
	const end = formatDate(invoice.period.end);
	if (start && end) return `${start} – ${end}`;
	return start ?? end ?? '—';
}

export function Invoices({ heading, className, ...rest }: InvoicesProps) {
	const t = useTranslator();
	const base = peekConfig()?.billingBase ?? '/subscription';
	const loaded = useStore(invoices);
	const list = loaded.value ?? [];
	const hidden = loaded.value === null && isForbidden(loaded.error);
	const printable = (invoice: InvoiceBasis): string => `${base}/invoices/${encodeURIComponent(invoice.id)}`;

	if (hidden) return null;
	return (
		<section className={cx('bridge-billing-section', className)} data-bridge-invoices="" {...rest}>
			<h2 className="bridge-billing-section-heading">{heading ?? t('billing.invoices.heading')}</h2>
			{loaded.value === null && loaded.error ? (
				<Alert variant="error">{errorMessage(loaded.error, t, 'error.generic')}</Alert>
			) : loaded.value === null ? (
				<p className="bridge-billing-section-empty" data-bridge-invoices-loading="">{t('billing.loading')}</p>
			) : list.length === 0 ? (
				<p className="bridge-billing-section-empty" data-bridge-invoices-empty="">{t('billing.invoices.empty')}</p>
			) : (
				<div className="bridge-billing-table-wrapper">
					<table className="bridge-billing-table">
						<thead>
							<tr>
								<th scope="col">{t('billing.invoices.number')}</th>
								<th scope="col">{t('billing.invoices.period')}</th>
								<th scope="col" className="bridge-billing-amount">{t('billing.amount')}</th>
								<th scope="col">{t('billing.status')}</th>
								<th scope="col">
									<span className="bridge-billing-sr-only">{t('billing.invoices.open')}</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{list.map((invoice) => (
								<tr key={invoice.id} data-bridge-invoice-row={invoice.id} data-status={invoice.status}>
									<td data-bridge-invoice-number="">{invoice.issued?.number ?? '—'}</td>
									<td>{period(invoice)}</td>
									<td className="bridge-billing-amount">{formatAmount(invoice.total, invoice.currency)}</td>
									<td>
										<span className="bridge-billing-invoice-status" data-status={invoice.status}>{invoiceStatusLabel(invoice.status)}</span>
									</td>
									<td className="bridge-billing-row-action">
										{invoice.issued?.url ? (
											<a href={invoice.issued.url} target="_blank" rel="noopener noreferrer" data-bridge-invoice-open="issued">{t('billing.invoices.viewInvoice')}</a>
										) : (
											<a href={printable(invoice)} data-bridge-invoice-open="details">{t('billing.invoices.viewDetails')}</a>
										)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</section>
	);
}
