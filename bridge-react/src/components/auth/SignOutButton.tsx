/**
 * Signs out here, in every tab, and at Bridge, then goes where you chose:
 *
 * - nothing set: where the app's settings on Bridge say (its sign-out address, or Bridge's sign-in page when its users
 *   sign in there), else the app's own sign-in page (`auth.afterSignOut`);
 * - `redirectTo="/goodbye"`: another page, only on this page's address or one of the app's addresses as Bridge lists
 *   them; any other address is refused and the default is used;
 * - `silent`: stay here, signed out, with no page reload, so your page shows its own signed-out view.
 *
 * The `signed-out` event reaches everything that listens in every case, and the session ends at Bridge, so a copied
 * token stops working. Pass `onSignOut` to run your own code instead of going anywhere. Pass children for your own label.
 */
import { useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { useTranslator } from '../../react/translator.js';

export interface SignOutButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'children'> {
	redirectTo?: string;
	/** Stay where the person is. */
	silent?: boolean;
	onSignOut?: () => void;
	children?: ReactNode;
	messages?: BridgeMessages;
}

export function SignOutButton({ redirectTo = undefined, silent = false, onSignOut, children, messages, ...rest }: SignOutButtonProps) {
	const t = useTranslator(messages);
	const [busy, setBusy] = useState(false);

	async function signOut() {
		if (busy) return;
		setBusy(true);
		try {
			// With your own `onSignOut` and no address, the page stays and your code decides what comes next.
			await getBridge().logout({ ...(redirectTo === undefined ? {} : { redirectTo }), ...(silent || (onSignOut !== undefined && redirectTo === undefined) ? { silent: true } : {}) });
		} finally {
			setBusy(false);
		}
		onSignOut?.();
	}

	return (
		<button type="button" data-bridge-sign-out="" data-loading={busy} disabled={busy} onClick={() => void signOut()} {...rest}>
			{children !== undefined && children !== null ? children : t('action.signOut')}
		</button>
	);
}
