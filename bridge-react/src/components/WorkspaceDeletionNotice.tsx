/**
 * The notice an Owner sees on every page while their workspace waits to be deleted (TBP-1165, owner 7 Dec 2026): "This
 * workspace is scheduled for deletion on <date>. Restore it to keep it." with a Restore button. Only its Owners can be
 * signed in to a workspace that waits (Bridge refuses everyone else), so the session's standing says when to show it;
 * the date is read from the workspace. Restore brings it back at once: the session is renewed, writes work again, and
 * the notice goes. Rendered by <BridgeBootstrap> unless its `deletionNotice` is false. The billing notice's rail look.
 */
import { useEffect, useState } from 'react';
import { getBridge } from '../core/client.js';
import { waitingForDeletion } from '../core/deletion.js';
import { errorMessage, screenLanguage } from '../core/i18n.js';
import { showNotice } from '../core/notice.js';
import { useSession } from '../react/hooks.js';
import { useTranslator } from '../react/translator.js';
import { formatDate } from './billing/plan-format.js';
import { Spinner } from './shared/Spinner.js';

export function WorkspaceDeletionNotice() {
	const t = useTranslator();
	/** The workspace the session is for, while it waits to be deleted; null otherwise. */
	const waiting = waitingForDeletion(useSession());
	const [deleteAt, setDeleteAt] = useState<string | null>(null);
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const date = formatDate(deleteAt, screenLanguage());

	useEffect(() => {
		setDeleteAt(null);
		setFailure(null);
		if (waiting === null) return;
		let current = true;
		getBridge()
			.team.workspace.get()
			.then(
				(found) => {
					if (current) setDeleteAt(typeof found.deleteAt === 'string' ? found.deleteAt : null);
				},
				() => undefined,
			);
		return () => {
			current = false;
		};
	}, [waiting]);

	async function restore() {
		if (busy) return;
		setBusy(true);
		setFailure(null);
		try {
			await getBridge().team.workspace.restore();
			showNotice(t('deletion.restored'));
		} catch (error) {
			setFailure(errorMessage(error, t));
		} finally {
			setBusy(false);
		}
	}

	if (waiting === null) return null;
	return (
		<div className="bridge-deletion-notice" data-bridge-deletion-notice="" role="alert">
			<div className="bbn-content">
				<strong className="bbn-title" data-bridge-deletion-notice-text="">{date === null ? t('deletion.bannerNoDate') : t('deletion.banner', { date })}</strong>
				{failure ? <span className="bbn-body" data-bridge-deletion-notice-error="">{failure}</span> : null}
			</div>
			<button type="button" className="bbn-cta" data-bridge-deletion-restore="" onClick={() => void restore()} disabled={busy}>
				{busy ? <Spinner size={16} /> : null} {t('deletion.restore')}
			</button>
		</div>
	);
}
