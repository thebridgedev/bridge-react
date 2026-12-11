/**
 * Invites one person by email, with a role the inviter may give: every role is listed, those they may not assign greyed
 * with Bridge's reason. Inviting an address that already has an invite sends a new one; the old link stops working.
 * Bridge enforces any limit; a refusal shows its message here.
 */
import type { AssignableRole, Invite } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type DialogHTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import { fieldValue, looksLikeEmail } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { FieldError } from '../shared/FieldError.js';
import { Spinner } from '../shared/Spinner.js';
import type { DialogActions } from './ConfirmDialog.js';
import { assignRefusal } from './refusal.js';
import { RolePicker } from './RolePicker.js';

export interface InviteDialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, 'open' | 'onClose'> {
	open?: boolean;
	onclose?: () => void;
	oninvited?: (invite: Invite) => void;
	titleSnippet?: ReactNode;
	actions?: (actions: DialogActions) => ReactNode;
}

export function InviteDialog({ open = false, onclose, oninvited, titleSnippet, actions, ...rest }: InviteDialogProps) {
	const t = useTranslator();
	const dialogEl = useRef<HTMLDialogElement>(null);
	const formEl = useRef<HTMLFormElement>(null);
	const [email, setEmail] = useState('');
	const [role, setRole] = useState('');
	const [roles, setRoles] = useState<AssignableRole[]>([]);
	const [defaultRole, setDefaultRole] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [refused, setRefused] = useState<{ heading: string; reason: string } | null>(null);
	const busy = useRef(false);

	// With no default role among them, the first entry leaves the role to Bridge: the workspace's join role.
	const options =
		defaultRole === null ? [{ key: '', name: t('team.invite.defaultRole'), assignable: true, reason: null }, ...roles] : roles;

	// TBP-1085: a missing or malformed address is said under the field (never a greyed-out button); Enter shows the same
	// pressed and busy state as a click.
	const checks = useFieldChecks();
	const emailProblem = checks.of('email', email);

	useEffect(() => {
		const el = dialogEl.current;
		if (!el) return;
		if (open && !el.open) {
			reset();
			el.showModal();
		} else if (!open && el.open) {
			el.close();
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open]);

	function reset() {
		setEmail('');
		setRole('');
		setRoles([]);
		setDefaultRole(null);
		setError(null);
		setRefused(null);
		checks.clear();
		void loadRoles();
	}

	async function loadRoles() {
		try {
			// Every role, with whether this person may give it and why not (Bridge's words), and the app's default role.
			const [answered, listed] = await Promise.all([getBridge().team.roles.forAssigning(), getBridge().team.roles.list()]);
			const fallback = listed.find((r) => r.isDefault)?.key ?? null;
			const chosen = fallback !== null && answered.some((r) => r.key === fallback && r.assignable) ? fallback : null;
			setDefaultRole(chosen);
			setRoles(answered);
			setRole(chosen ?? '');
		} catch (err) {
			setError(errorMessage(err, t));
		}
	}

	async function submit() {
		if (busy.current) return;
		const typed = fieldValue(formEl.current, 'email') ?? email;
		setEmail(typed);
		const address = typed.trim();
		const problem = address === '' ? t('form.emailMissing') : !looksLikeEmail(address) ? t('profile.email.invalid') : undefined;
		setError(null);
		if (!checks.check(formEl.current, { email: problem }, { email: typed })) return;
		busy.current = true;
		setLoading(true);
		setError(null);
		setRefused(null);
		try {
			const invite = await getBridge().team.invites.create(role ? { email: address, role } : { email: address });
			oninvited?.(invite);
			onclose?.();
		} catch (err) {
			const why = assignRefusal(err);
			setRefused(why);
			setError(why === null ? errorMessage(err, t) : null);
		} finally {
			busy.current = false;
			setLoading(false);
		}
	}

	return (
		<dialog ref={dialogEl} data-bridge-team-dialog="" onClose={() => onclose?.()} {...rest}>
			<div className="bridge-team-dialog-content">
				{titleSnippet !== undefined && titleSnippet !== null ? (
					titleSnippet
				) : (
					<>
						<h3 className="bridge-team-dialog-title">{t('team.invite.heading')}</h3>
						<p className="bridge-team-dialog-subtitle">{t('team.invite.subtitle')}</p>
					</>
				)}

				{error ? (
					<div className="bridge-team-dialog-error">
						<Alert variant="error">{error}</Alert>
					</div>
				) : refused ? (
					<div className="bridge-team-dialog-error">
						<Alert variant="error" data-bridge-assign-refused="">
							<span className="bridge-team-refusal-heading">{refused.heading}</span>
							{refused.reason}
						</Alert>
					</div>
				) : null}

				<form
					noValidate
					ref={formEl}
					onSubmit={(e) => {
						e.preventDefault();
						void submit();
					}}
				>
					<div className="bridge-team-form-group">
						<label htmlFor="bridge-add-emails">{t('team.invite.email')}</label>
						<input
							id="bridge-add-emails"
							name="email"
							type="email"
							autoComplete="off"
							placeholder="name@example.com"
							value={email}
							onChange={(e) => setEmail(e.currentTarget.value)}
							disabled={loading}
							aria-invalid={emailProblem ? 'true' : undefined}
							aria-describedby={emailProblem ? 'bridge-add-emails-problem' : undefined}
						/>
						<FieldError id="bridge-add-emails-problem" field="email" message={emailProblem} />
					</div>

					{roles.length > 0 ? (
						<div className="bridge-team-form-group">
							<span className="bridge-team-label" id="bridge-invite-role-label">
								{t('team.role')}
							</span>
							<RolePicker id="bridge-invite-role" labelledby="bridge-invite-role-label" roles={options} value={role} onValueChange={setRole} disabled={loading} />
						</div>
					) : null}
				</form>

				{actions ? (
					actions({ loading, onconfirm: () => void submit(), oncancel: onclose })
				) : (
					<div className="bridge-team-dialog-actions">
						<button type="button" className="bridge-btn bridge-btn-secondary" onClick={() => onclose?.()} disabled={loading}>
							{t('team.cancel')}
						</button>
						<button type="button" className="bridge-btn bridge-btn-primary" onClick={() => void submit()} disabled={loading}>
							{loading ? (
								<>
									<Spinner size={16} /> {t('team.invite.sending')}
								</>
							) : (
								t('team.invite.send')
							)}
						</button>
					</div>
				)}
			</div>
		</dialog>
	);
}
