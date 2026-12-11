/**
 * One period's billing details, printable (TBP-1016): the lines with their discounts, the deal's discount, tax and
 * totals, and the buyer. It is not an invoice, and says so: the invoice comes from the issuing system. Print prints this
 * page only.
 *
 * `<BridgeBillingRoutes>` serves it at `<billing base>/invoices/<id>`; elsewhere, pass the basis's `id`.
 */
import { useEffect, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import { errorMessage, type BridgeMessageKey } from '../../core/i18n.js';
import { getInvoice, invoices, invoiceStatusLabel, type InvoiceBasis, type InvoiceLine } from '../../core/invoices.js';
import { get } from '../../core/store.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { formatAmount, formatDate } from './plan-format.js';

export interface InvoicePrintProps extends HTMLAttributes<HTMLElement> {
	/** The invoice basis to show. */
	id: string;
}

const money = (amount: number | null | undefined, basis: InvoiceBasis): string => formatAmount(amount ?? 0, basis.currency);
const percent = (basisPoints: number): string => `${(basisPoints / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;
const lineKind: Record<InvoiceLine['kind'], BridgeMessageKey> = { plan: 'billing.line.plan', addon: 'billing.line.addon', usage: 'billing.line.usage', proration: 'billing.line.proration' };

function period(basis: InvoiceBasis): string {
	const start = formatDate(basis.period.start);
	const end = formatDate(basis.period.end);
	return start && end ? `${start} – ${end}` : (start ?? end ?? '—');
}

// Already in the list when the person came from it; otherwise fetched on its own.
const listed = (wanted: string): InvoiceBasis | null => get(invoices).value?.find((each) => each.id === wanted) ?? null;

export function InvoicePrint({ id, className, ...rest }: InvoicePrintProps) {
	const t = useTranslator();
	// Read so a list that arrives later is used.
	useStore(invoices);
	const [fetched, setFetched] = useState<InvoiceBasis | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const invoice = fetched?.id === id ? fetched : listed(id);

	useEffect(() => {
		const wanted = id;
		if (listed(wanted) !== null) return;
		let alive = true;
		setFailure(null);
		getInvoice(wanted, getBridge()).then(
			(found) => {
				if (alive) setFetched(found);
			},
			(error: unknown) => {
				if (alive) setFailure((error as { status?: number } | null)?.status === 404 ? t('billing.invoice.notFound') : errorMessage(error, t, 'error.generic'));
			},
		);
		return () => {
			alive = false;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [id]);

	return (
		<article className={cx('bridge-billing-section', 'bridge-invoice', className)} data-bridge-invoice={id} {...rest}>
			{invoice ? (
				<>
					<header className="bridge-invoice-header">
						<div>
							<h2 className="bridge-billing-section-heading">{t('billing.invoice.heading', { period: period(invoice) })}</h2>
							<p className="bridge-invoice-not" data-bridge-invoice-not-an-invoice="">{t('billing.invoice.notAnInvoice')}</p>
						</div>
						<button type="button" className="bridge-btn-secondary" data-bridge-invoice-print="" onClick={() => window.print()}>{t('billing.invoice.print')}</button>
					</header>

					<dl className="bridge-billing-details-list bridge-invoice-facts">
						<div>
							<dt className="bridge-billing-label">{t('billing.invoice.number')}</dt>
							<dd>{invoice.issued?.number ?? '—'}</dd>
						</div>
						<div>
							<dt className="bridge-billing-label">{t('billing.status')}</dt>
							<dd data-bridge-invoice-status={invoice.status}>{invoiceStatusLabel(invoice.status)}</dd>
						</div>
						{invoice.issued?.issuedAt ? (
							<div>
								<dt className="bridge-billing-label">{t('billing.invoice.issued')}</dt>
								<dd>{formatDate(invoice.issued.issuedAt)}</dd>
							</div>
						) : null}
						{invoice.issued?.dueAt ? (
							<div>
								<dt className="bridge-billing-label">{t('billing.invoice.due')}</dt>
								<dd>{formatDate(invoice.issued.dueAt)}</dd>
							</div>
						) : null}
						{invoice.paidAt ? (
							<div>
								<dt className="bridge-billing-label">{t('billing.invoice.paid')}</dt>
								<dd>{formatDate(invoice.paidAt)}</dd>
							</div>
						) : null}
					</dl>

					{invoice.buyer ? (
						<div className="bridge-invoice-buyer" data-bridge-invoice-buyer="">
							<span className="bridge-billing-label">{t('billing.invoice.billedTo')}</span>
							{invoice.buyer.name ? <strong>{invoice.buyer.name}</strong> : null}
							{invoice.buyer.address ? <span className="bridge-billing-address">{invoice.buyer.address}</span> : null}
							{invoice.buyer.country ? <span>{invoice.buyer.country}</span> : null}
							{invoice.buyer.taxId ? <span>{t('billing.invoice.vatNumber', { taxId: invoice.buyer.taxId })}</span> : null}
							{invoice.buyer.invoiceEmail ? <span>{invoice.buyer.invoiceEmail}</span> : null}
						</div>
					) : null}

					<div className="bridge-billing-table-wrapper">
						<table className="bridge-billing-table" data-bridge-invoice-lines="">
							<thead>
								<tr>
									<th scope="col">{t('billing.invoice.item')}</th>
									<th scope="col" className="bridge-billing-amount">{t('billing.invoice.quantity')}</th>
									<th scope="col" className="bridge-billing-amount">{t('billing.invoice.listPrice')}</th>
									<th scope="col" className="bridge-billing-amount">{t('billing.invoice.discount')}</th>
									<th scope="col" className="bridge-billing-amount">{t('billing.amount')}</th>
								</tr>
							</thead>
							<tbody>
								{invoice.lines.map((line, index) => (
									<tr key={index} data-bridge-invoice-line={line.kind}>
										<td>
											<span className="bridge-invoice-line-name">{line.name}</span> <span className="bridge-invoice-line-kind">{lineKind[line.kind] === undefined ? line.kind : t(lineKind[line.kind])}</span>
										</td>
										<td className="bridge-billing-amount">{line.quantity}</td>
										<td className="bridge-billing-amount">{money(line.listAmount, invoice)}</td>
										<td className="bridge-billing-amount">{line.listAmount * line.quantity > line.amount ? `−${money(line.listAmount * line.quantity - line.amount, invoice)}` : '—'}</td>
										<td className="bridge-billing-amount">{money(line.amount, invoice)}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>

					<dl className="bridge-invoice-totals" data-bridge-invoice-totals="">
						{invoice.dealDiscount ? (
							<div data-bridge-invoice-deal-discount="">
								<dt>{t('billing.dealDiscount')}</dt>
								<dd>−{money(invoice.dealDiscount, invoice)}</dd>
							</div>
						) : null}
						<div>
							<dt>{t('billing.subtotal')}</dt>
							<dd>{money(invoice.subtotal, invoice)}</dd>
						</div>
						{invoice.tax && invoice.tax.basisPoints !== null ? (
							<div data-bridge-invoice-tax="">
								<dt>{t('billing.invoice.tax', { rate: percent(invoice.tax.basisPoints) })}</dt>
								<dd>{money(invoice.tax.amount, invoice)}</dd>
							</div>
						) : null}
						<div className="bridge-invoice-total" data-bridge-invoice-total="">
							<dt>{t('billing.invoice.total')}</dt>
							<dd>{money(invoice.total, invoice)}</dd>
						</div>
					</dl>
				</>
			) : failure ? (
				<Alert variant="error">{failure}</Alert>
			) : (
				<Spinner />
			)}
		</article>
	);
}
