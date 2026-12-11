/**
 * Removing the signed-in person's password (TBP-862), where they may: a passkey and a proven address are their way in
 * without it. Asked to be confirmed first. Passkeys' password row and My profile's one Password section (TBP-1141) both
 * place it. `brief`: without the line that the person can sign in with their password (the section says it already).
 */
import { isBridgeError } from '@nebulr-group/bridge-auth-core';
import { useRef, useState } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';

export interface PasswordRemovalProps {
	/** Whether the password may go now, and why not (`no_passkey`, `address_not_proven`). */
	password: { readonly removable: boolean; readonly why?: string };
	/** Without the line "You can sign in with your password". @default false */
	brief?: boolean;
	/** The class of its lines of text. @default "bridge-passkey-meta" for the reasons */
	textClass?: string;
	onRemoved?: () => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	locale?: string | null;
}

export function PasswordRemoval({ password, brief = false, textClass = undefined, onRemoved, onError, messages, locale = undefined }: PasswordRemovalProps) {
	const t = useTranslator(messages, locale);
	const [confirming, setConfirming] = useState(false);
	const [busy, setBusy] = useState(false);
	const busyRef = useRef(false);
	const [failure, setFailure] = useState<string | null>(null);

	async function remove() {
		if (busyRef.current) return;
		busyRef.current = true;
		setBusy(true);
		setFailure(null);
		try {
			await getBridge().passkeys.removePassword();
			setConfirming(false);
			onRemoved?.();
		} catch (error) {
			if (isBridgeError(error, 'conflict') && error.code === 'no_passkey') setFailure(t('password.removeNeedsPasskey'));
			else setFailure(errorMessage(error, t));
			onError?.(error);
		} finally {
			busyRef.current = false;
			setBusy(false);
		}
	}

	return (
		<div className="bridge-password-removal" data-bridge-password-removal="">
			{confirming ? (
				<>
					<p className={textClass} data-bridge-password-remove-confirm="">{t('password.removeConfirm')}</p>
					<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-password-remove-yes="" onClick={() => void remove()} disabled={busy}>
						{busy ? <Spinner size={16} /> : null} {t('password.remove')}
					</button>{' '}
					<button type="button" className="bridge-link" onClick={() => setConfirming(false)} disabled={busy}>
						{t('passkey.offerLater')}
					</button>
				</>
			) : (
				<>
					{!brief ? <p className={textClass}>{t('password.rowText')}</p> : null}
					{password.removable ? (
						<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-password-remove="" onClick={() => setConfirming(true)} disabled={busy}>
							{t('password.remove')}
						</button>
					) : password.why === 'no_passkey' ? (
						<p className={textClass ?? 'bridge-passkey-meta'} data-bridge-password-needs-passkey="">{t('password.removeNeedsPasskey')}</p>
					) : password.why === 'address_not_proven' ? (
						<p className={textClass ?? 'bridge-passkey-meta'} data-bridge-password-needs-email="">{t('password.removeNeedsEmail')}</p>
					) : null}
				</>
			)}
			{failure ? <Alert variant="error" data-bridge-password-remove-error="">{failure}</Alert> : null}
		</div>
	);
}
