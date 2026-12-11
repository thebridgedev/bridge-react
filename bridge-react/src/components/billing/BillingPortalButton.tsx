/**
 * "Manage billing": opens the workspace's billing portal (payment method, invoices, cancelling). The portal address is
 * fetched on click, since it is short-lived. Renders only for a person with the `billingManage` flag.
 */
import { useMemo, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { bridgeClient, getBridge } from '../../core/client.js';
import { canManageBilling } from '../../core/flags.js';
import { errorMessage } from '../../core/i18n.js';
import { cx } from '../../react/cx.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';

export interface BillingPortalButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
	/** The button text. @default 'Manage billing', in the screen's language */
	label?: string;
	/** Replaces the button text. */
	children?: ReactNode;
}

export function BillingPortalButton({ label, children, className, ...rest }: BillingPortalButtonProps) {
	const t = useTranslator();
	const client = useStore(bridgeClient);
	const canManage = useStore(useMemo(() => canManageBilling(), [client]));
	const [opening, setOpening] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	async function openPortal() {
		if (opening) return;
		setOpening(true);
		setFailure(null);
		try {
			const { url } = await getBridge().billing.portal();
			window.location.assign(url);
		} catch (error) {
			setFailure(errorMessage(error, t, 'error.generic'));
			setOpening(false);
		}
	}

	if (!canManage) return null;
	return (
		<>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			<button
				type="button"
				className={cx('bridge-btn-secondary', 'bridge-billing-portal-btn', className)}
				data-bridge-billing-portal=""
				data-loading={opening}
				disabled={opening}
				onClick={() => void openPortal()}
				{...rest}
			>
				{children !== undefined && children !== null ? children : (label ?? t('billing.manage'))}
			</button>
		</>
	);
}
