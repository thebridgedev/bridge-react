/**
 * My profile's last card (TBP-1148, owner 3 Dec 2026): the person removes their own user from the workspace they are
 * signed in to, and only that one. It says so, names the workspace, and asks once more before it acts; Bridge asks for a
 * recent sign-in (the recheck dialog). The workspace's only Owner is refused, with the workspace named. Once removed,
 * the person is signed out (their access there ended at Bridge), a short notice says what happened, and they go to the
 * app's home, which sends them to sign in. Deleting the whole account stays the app owner's action.
 */
import { isBridgeError, type BridgeError } from '@nebulr-group/bridge-auth-core';
import { useState } from 'react';
import { getBridge } from '../../core/client.js';
import { errorMessage, type BridgeTranslator } from '../../core/i18n.js';
import { showNotice } from '../../core/notice.js';
import { withRecheck } from '../../core/recheck.js';
import { goto } from '../../core/router.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';

export interface LeaveWorkspaceProps {
	/** The workspace the person is signed in to. */
	workspace: { readonly id: string; readonly name: string | null };
	t: BridgeTranslator;
	onError?: (error: unknown) => void;
}

export function LeaveWorkspace({ workspace, t, onError }: LeaveWorkspaceProps) {
	const name = workspace.name ?? workspace.id;
	const [confirming, setConfirming] = useState(false);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	async function leave() {
		if (busy) return;
		setBusy(true);
		setFailure(null);
		try {
			await withRecheck(() => getBridge().workspaces.leave(workspace.id));
			showNotice(t('leave.done', { workspace: name }));
			void goto('/', { invalidateAll: true });
		} catch (error) {
			if (!isBridgeError(error, 'cancelled')) {
				setFailure(isBridgeError(error) && (error as BridgeError).status === 409 ? t('leave.onlyOwner', { workspace: name }) : errorMessage(error, t));
				onError?.(error);
			}
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className="bridge-profile-section" data-bridge-profile-leave={confirming ? 'confirming' : 'ready'}>
			<h4 className="bridge-profile-section-title">{t('leave.heading')}</h4>
			<p className="bridge-step-desc" data-bridge-profile-leave-intro="">
				{t('leave.intro', { workspace: name })}
			</p>
			{failure ? (
				<Alert variant="error" data-bridge-profile-leave-error="">
					{failure}
				</Alert>
			) : null}
			{!confirming ? (
				<button type="button" className="bridge-btn bridge-btn-danger" data-bridge-profile-leave-start="" onClick={() => setConfirming(true)}>
					{t('leave.start', { workspace: name })}
				</button>
			) : (
				<div role="alertdialog" aria-label={t('leave.heading')} data-bridge-profile-leave-confirm="">
					<p className="bridge-step-desc">{t('leave.confirm', { workspace: name })}</p>
					<div className="bridge-actions">
						<button type="button" className="bridge-btn bridge-btn-danger" data-bridge-profile-leave-confirm-button="" onClick={() => void leave()} disabled={busy}>
							{busy ? <Spinner size={16} /> : null} {t('leave.confirmButton')}
						</button>
						<button
							type="button"
							className="bridge-btn bridge-btn-secondary"
							onClick={() => {
								setConfirming(false);
								setFailure(null);
							}}
							disabled={busy}
						>
							{t('tools.cancel')}
						</button>
					</div>
				</div>
			)}
		</section>
	);
}
