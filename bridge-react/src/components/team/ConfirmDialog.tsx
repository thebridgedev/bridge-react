/**
 * A yes-or-no dialog for a team action, such as removing a member. `detail` adds a line under the message (what else
 * goes with it); `error` shows a refusal without closing the dialog.
 */
import { useEffect, useRef, type DialogHTMLAttributes, type ReactNode } from 'react';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';

/** What a dialog's own `actions` render function is given. */
export interface DialogActions {
	readonly loading: boolean;
	readonly onconfirm?: () => void;
	readonly oncancel?: () => void;
}

export interface ConfirmDialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, 'open' | 'title' | 'onClose'> {
	open?: boolean;
	title?: string;
	message?: string;
	detail?: string | null;
	error?: string | null;
	confirmLabel?: string;
	variant?: 'danger' | 'default';
	loading?: boolean;
	onconfirm?: () => void;
	oncancel?: () => void;
	titleSnippet?: ReactNode;
	actions?: (actions: DialogActions) => ReactNode;
}

export function ConfirmDialog({ open = false, title, message, detail = null, error = null, confirmLabel, variant = 'danger', loading = false, onconfirm, oncancel, titleSnippet, actions, ...rest }: ConfirmDialogProps) {
	// The defaults are in the screen's language: "Confirm", "Are you sure?".
	const t = useTranslator();
	const dialogEl = useRef<HTMLDialogElement>(null);

	useEffect(() => {
		const el = dialogEl.current;
		if (!el) return;
		if (open && !el.open) el.showModal();
		else if (!open && el.open) el.close();
	}, [open]);

	return (
		<dialog ref={dialogEl} data-bridge-team-dialog="" data-variant={variant} onClose={() => oncancel?.()} {...rest}>
			<div className="bridge-team-dialog-content">
				{titleSnippet !== undefined && titleSnippet !== null ? (
					titleSnippet
				) : (
					<>
						<h3 className="bridge-team-dialog-title">{title ?? t('team.confirm.title')}</h3>
						<p className="bridge-team-dialog-message">{message ?? t('team.confirm.message')}</p>
					</>
				)}

				{detail ? (
					<p className="bridge-team-dialog-message" data-bridge-team-dialog-detail="">
						{detail}
					</p>
				) : null}

				{error ? (
					<div className="bridge-team-dialog-error">
						<Alert variant="error">{error}</Alert>
					</div>
				) : null}

				{actions ? (
					actions({ loading, onconfirm, oncancel })
				) : (
					<div className="bridge-team-dialog-actions">
						<button type="button" className="bridge-btn bridge-btn-secondary" onClick={() => oncancel?.()} disabled={loading}>
							{t('team.cancel')}
						</button>
						<button type="button" className={`bridge-btn ${variant === 'danger' ? 'bridge-btn-danger' : 'bridge-btn-primary'}`} onClick={() => onconfirm?.()} disabled={loading}>
							{loading ? t('team.confirm.processing') : (confirmLabel ?? t('team.confirm.confirm'))}
						</button>
					</div>
				)}
			</div>
		</dialog>
	);
}
