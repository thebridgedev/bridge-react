/**
 * Deleting one's own account (TBP-985): what goes, said plainly, the person types their email to confirm, and a recent
 * sign-in is asked (the recheck dialog). Bridge refuses a workspace's last Owner, with its own words. Once deleted, the
 * person is signed out everywhere and `onDeleted` runs (default: the app's home).
 */
import { isBridgeError } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { withRecheck } from '../../core/recheck.js';
import { goto } from '../../core/router.js';
import { useUser } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';

export interface DeleteAccountProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onError'> {
	/** Called once the account is deleted and the person signed out. @default the app's home page */
	onDeleted?: () => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function DeleteAccount({ onDeleted, onError, messages, className, ...rest }: DeleteAccountProps) {
	const t = useTranslator(messages);
	const [open, setOpen] = useState(false);
	const [typed, setTyped] = useState('');
	const [busy, setBusy] = useState(false);
	const busyRef = useRef(false);
	const [failure, setFailure] = useState<string | null>(null);
	const email = useUser()?.email ?? '';

	async function remove() {
		if (busyRef.current || email === '' || typed.trim().toLowerCase() !== email.toLowerCase()) return;
		busyRef.current = true;
		setBusy(true);
		setFailure(null);
		try {
			await withRecheck(() => getBridge().me.delete());
			if (onDeleted) onDeleted();
			else void goto('/', { invalidateAll: true });
		} catch (error) {
			if (!isBridgeError(error, 'cancelled')) {
				setFailure(errorMessage(error, t));
				onError?.(error);
			}
		} finally {
			busyRef.current = false;
			setBusy(false);
		}
	}

	return (
		<div className={`bridge-delete-account ${className ?? ''}`} data-bridge-delete-account="" {...rest}>
			<h3 className="bridge-step-title">Delete account</h3>
			{!open ? (
				<>
					<p className="bridge-step-desc">Deletes your account in this app for good: your workspaces' memberships, every sign-in and connected tool, and your personal data.</p>
					<button type="button" className="bridge-btn bridge-btn-danger" data-bridge-delete-account-start="" onClick={() => setOpen(true)}>
						Delete my account
					</button>
				</>
			) : (
				<>
					<p className="bridge-step-desc" data-bridge-delete-account-warning="">
						This cannot be undone. You leave every workspace of this app, every session and connected tool (CLI, AI assistants) stops, and the app's sign-in service erases what it keeps about you. Type your email, {email}, to confirm.
					</p>
					{failure ? <Alert variant="error" data-bridge-delete-account-error="">{failure}</Alert> : null}
					<form
						onSubmit={(event) => {
							event.preventDefault();
							void remove();
						}}
					>
						<label className="bridge-label" htmlFor="bridge-delete-account-email">Your email</label>
						<input id="bridge-delete-account-email" className="bridge-input" type="email" autoComplete="off" value={typed} onChange={(event) => setTyped(event.currentTarget.value)} disabled={busy} />
						<div className="bridge-actions">
							<button type="submit" className="bridge-btn bridge-btn-danger" data-bridge-delete-account-confirm="" disabled={busy || typed.trim().toLowerCase() !== email.toLowerCase() || email === ''}>
								Delete my account
							</button>
							<button
								type="button"
								className="bridge-link"
								onClick={() => {
									setOpen(false);
									setTyped('');
									setFailure(null);
								}}
								disabled={busy}
							>
								Cancel
							</button>
						</div>
					</form>
				</>
			)}
		</div>
	);
}
