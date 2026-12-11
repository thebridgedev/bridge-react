/**
 * "Add a card" (TBP-1016): for a workspace waiting for a card (it pays by card, and none is saved yet). Opens the payment
 * provider's own card page, which returns here; the card is then confirmed with Bridge and the page says so. Renders
 * only for a person with the `billingManage` flag, and only while the workspace waits for a card.
 */
import { useEffect, useMemo, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { bridgeClient, getBridge } from '../../core/client.js';
import { canManageBilling } from '../../core/flags.js';
import { errorMessage } from '../../core/i18n.js';
import { payerDetails, readCardSaved, startCardSetup } from '../../core/invoices.js';
import { replaceState } from '../../core/router.js';
import { billing } from '../../core/stores.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';

// One confirmation per return, however many buttons are on the page.
let lastConfirmation: { readonly session: string; readonly done: Promise<unknown> } | null = null;

export interface AddCardButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
	/** The button text. @default 'Add a card', in the screen's language */
	label?: string;
	/** Replaces the button text. */
	children?: ReactNode;
}

function cleanAddress() {
	const url = new URL(location.href);
	url.searchParams.delete('stripe_card_saved');
	url.searchParams.delete('session_id');
	replaceState(url);
}

export function AddCardButton({ label, children, className, ...rest }: AddCardButtonProps) {
	const t = useTranslator();
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const payer = useStore(payerDetails);
	const waiting = payer.value?.paysBy?.method === 'card_pending';
	const [opening, setOpening] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [outcome, setOutcome] = useState<'confirming' | 'saved' | null>(null);

	async function addCard() {
		if (opening) return;
		setOpening(true);
		setFailure(null);
		try {
			const { url } = await startCardSetup(location.href);
			window.location.assign(url);
		} catch (error) {
			setFailure(errorMessage(error, t, 'error.generic'));
			setOpening(false);
		}
	}

	// Back from the provider's card page: confirm the card with Bridge, once.
	useEffect(() => {
		const saved = readCardSaved(location.href);
		if (saved === null) return;
		let alive = true;
		setOutcome('confirming');
		const first = lastConfirmation === null || lastConfirmation.session !== saved.session;
		if (first) lastConfirmation = { session: saved.session, done: getBridge().billing.confirmCheckout(saved.session) };
		lastConfirmation!.done
			.then(
				() => {
					if (alive) setOutcome('saved');
				},
				(error: unknown) => {
					if (!alive) return;
					setOutcome(null);
					setFailure(errorMessage(error, t, 'error.generic'));
				},
			)
			.finally(() => {
				if (!first) return;
				cleanAddress();
				void payerDetails.refresh();
				void billing.refresh();
			});
		return () => {
			alive = false;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	if (!canManage) return null;
	return (
		<>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			{outcome === 'confirming' ? (
				<Alert variant="info" data-bridge-add-card-outcome="confirming">{t('billing.card.saving')}</Alert>
			) : outcome === 'saved' ? (
				<Alert variant="success" data-bridge-add-card-outcome="saved">{t('billing.card.saved')}</Alert>
			) : null}
			{waiting && outcome === null ? (
				<button
					type="button"
					className={cx('bridge-btn-secondary', 'bridge-billing-portal-btn', className)}
					data-bridge-add-card=""
					data-loading={opening}
					disabled={opening}
					onClick={() => void addCard()}
					{...rest}
				>
					{children !== undefined && children !== null ? children : (label ?? t('billing.card.add'))}
				</button>
			) : null}
		</>
	);
}
