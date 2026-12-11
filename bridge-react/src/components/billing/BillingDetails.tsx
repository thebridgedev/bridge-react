/**
 * The buyer on the workspace's invoices (TBP-1016): company name, address, VAT number and the address invoices go to. A
 * person with the `billingManage` flag edits them and saves; anyone else who may read the workspace's billing sees them.
 * Changes apply from the next invoice.
 *
 * It also says who emails the invoices: the payment provider, when one issues them, or the app itself.
 *
 * `<BridgeBillingRoutes>` shows it on the subscription page. It shows nothing for a person who may not read the
 * workspace's billing.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type HTMLAttributes } from 'react';
import { bridgeClient } from '../../core/client.js';
import { canManageBilling } from '../../core/flags.js';
import { errorMessage } from '../../core/i18n.js';
import { invoices, isForbidden, payerDetails, updatePayer, type PayerDetails } from '../../core/invoices.js';
import { get } from '../../core/store.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';

export interface BillingDetailsProps extends HTMLAttributes<HTMLElement> {
	/** The section heading. @default 'Billing details', in the screen's language */
	heading?: string;
	/** The app's name, in "Invoices are sent by <app> from its own system". @default 'the app', in the screen's language */
	appName?: string;
}

type Form = { name: string; address: string; taxId: string; invoiceEmail: string };
const fromDetails = (d: PayerDetails | null): Form => ({ name: d?.name ?? '', address: d?.address ?? '', taxId: d?.taxId ?? '', invoiceEmail: d?.invoiceEmail ?? '' });

export function BillingDetails({ heading, appName, className, ...rest }: BillingDetailsProps) {
	const t = useTranslator();
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const loaded = useStore(payerDetails);
	const details = loaded.value;
	const hidden = details === null && isForbidden(loaded.error);

	// Who emails invoices: the latest invoice's issuer says whether a payment provider issues them (null: the app).
	const latest = useStore(invoices).value?.[0] ?? null;
	const sender = latest === null ? null : latest.issuer !== null ? 'provider' : 'app';

	// Filled at once from details already fetched, so the first render (also on the server) shows them.
	const [known] = useState(() => get(payerDetails).value);
	const [form, setForm] = useState<Form>(() => fromDetails(known));
	const loadedFrom = useRef<PayerDetails | null>(known);
	const [saving, setSaving] = useState(false);
	const [saved, setSaved] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	// Fill the form from the details when they arrive or change, unless the person is editing.
	useEffect(() => {
		if (details === null || details === loadedFrom.current) return;
		const was = loadedFrom.current;
		const editing = was !== null && JSON.stringify(form) !== JSON.stringify(fromDetails(was));
		loadedFrom.current = details;
		if (!editing) setForm(fromDetails(details));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [details]);

	const initial = details === null ? form : fromDetails(details);
	const dirty = JSON.stringify(form) !== JSON.stringify(fromDetails(details));
	const field = (key: keyof Form) => (event: { currentTarget: { value: string } }) => {
		const value = event.currentTarget.value;
		setForm((f) => ({ ...f, [key]: value }));
	};

	async function save(event: FormEvent<HTMLFormElement>): Promise<void> {
		event.preventDefault();
		if (saving || !canManage) return;
		setSaving(true);
		setSaved(false);
		setFailure(null);
		try {
			const change = { name: form.name.trim(), address: form.address.trim(), taxId: form.taxId.trim(), invoiceEmail: form.invoiceEmail.trim() };
			const next = await updatePayer(change);
			loadedFrom.current = next;
			setForm(fromDetails(next));
			setSaved(true);
			await payerDetails.refresh();
		} catch (error) {
			setFailure(error instanceof Error && !('kind' in error) && error.message ? error.message : errorMessage(error, t, 'error.generic'));
		} finally {
			setSaving(false);
		}
	}

	if (hidden) return null;
	return (
		<section className={cx('bridge-billing-section', className)} data-bridge-billing-details="" data-editable={canManage} {...rest}>
			<h2 className="bridge-billing-section-heading">{heading ?? t('billing.details.heading')}</h2>
			{details === null && loaded.error ? (
				<Alert variant="error">{errorMessage(loaded.error, t, 'error.generic')}</Alert>
			) : details === null ? (
				<p className="bridge-billing-section-empty" data-bridge-billing-details-loading="">{t('billing.loading')}</p>
			) : canManage ? (
				<form className="bridge-billing-details-form" onSubmit={(event) => void save(event)} data-bridge-billing-details-form="">
					<div className="bridge-billing-field">
						<label className="bridge-label" htmlFor="bridge-billing-name">{t('billing.details.companyName')}</label>
						<input id="bridge-billing-name" className="bridge-input" type="text" autoComplete="organization" maxLength={200} value={form.name} onChange={field('name')} data-bridge-billing-details-name="" />
					</div>
					<div className="bridge-billing-field">
						<label className="bridge-label" htmlFor="bridge-billing-address">{t('billing.details.address')}</label>
						<textarea id="bridge-billing-address" className="bridge-input" rows={3} autoComplete="street-address" maxLength={500} value={form.address} onChange={field('address')} data-bridge-billing-details-address=""></textarea>
					</div>
					<div className="bridge-billing-field">
						<label className="bridge-label" htmlFor="bridge-billing-tax-id">{t('billing.vatNumber')}</label>
						<input id="bridge-billing-tax-id" className="bridge-input" type="text" maxLength={40} value={form.taxId} onChange={field('taxId')} data-bridge-billing-details-tax-id="" />
					</div>
					<div className="bridge-billing-field">
						<label className="bridge-label" htmlFor="bridge-billing-invoice-email">{t('billing.details.invoiceEmail')}</label>
						<input id="bridge-billing-invoice-email" className="bridge-input" type="email" autoComplete="email" maxLength={320} value={form.invoiceEmail} onChange={field('invoiceEmail')} data-bridge-billing-details-invoice-email="" />
					</div>
					{failure ? <Alert variant="error">{failure}</Alert> : saved && !dirty ? <Alert variant="success">{t('billing.details.saved')}</Alert> : null}
					<div className="bridge-billing-details-actions">
						<button type="submit" className="bridge-btn-primary" data-bridge-billing-details-save="" data-loading={saving} disabled={saving || !dirty}>
							{saving ? t('billing.saving') : t('billing.details.save')}
						</button>
					</div>
				</form>
			) : (
				<dl className="bridge-billing-details-list" data-bridge-billing-details-readonly="">
					<div>
						<dt className="bridge-billing-label">{t('billing.details.companyName')}</dt>
						<dd>{initial.name || '—'}</dd>
					</div>
					<div>
						<dt className="bridge-billing-label">{t('billing.details.address')}</dt>
						<dd className="bridge-billing-address">{initial.address || '—'}</dd>
					</div>
					<div>
						<dt className="bridge-billing-label">{t('billing.vatNumber')}</dt>
						<dd>{initial.taxId || '—'}</dd>
					</div>
					<div>
						<dt className="bridge-billing-label">{t('billing.details.invoiceEmail')}</dt>
						<dd>{initial.invoiceEmail || '—'}</dd>
					</div>
				</dl>
			)}
			{details !== null ? (
				<>
					<p className="bridge-billing-section-note" data-bridge-billing-details-note="">{t('billing.details.applyNext')}</p>
					{sender === 'provider' ? (
						<p className="bridge-billing-section-note" data-bridge-billing-details-sender="provider">{t('billing.details.sentByProvider')}</p>
					) : sender === 'app' ? (
						<p className="bridge-billing-section-note" data-bridge-billing-details-sender="app">{t('billing.details.sentByApp', { app: appName ?? t('billing.details.theApp') })}</p>
					) : null}
				</>
			) : null}
		</section>
	);
}
