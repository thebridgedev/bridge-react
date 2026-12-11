/**
 * Changes a member's role, or turns their access off and on. Every role is listed; those the editor may not assign are
 * greyed with Bridge's reason. Bridge decides; a refusal shows here, with the same words.
 */
import type { AssignableRole, Member, MemberActions, MemberUpdate } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type DialogHTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import { errorMessage } from '../../core/i18n.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { rowActions } from './actions.js';
import type { DialogActions } from './ConfirmDialog.js';
import { assignRefusal } from './refusal.js';
import { RolePicker } from './RolePicker.js';

export interface EditMemberDialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, 'open' | 'onClose'> {
	open?: boolean;
	member?: Member | null;
	onclose?: () => void;
	onupdated?: (member: Member) => void;
	titleSnippet?: ReactNode;
	actions?: (actions: DialogActions) => ReactNode;
}

// A member whose access is off reads as disabled or suspended.
const isOff = (m: Member) => m.status === 'disabled' || m.status === 'suspended';

export function EditMemberDialog({ open = false, member = null, onclose, onupdated, titleSnippet, actions, ...rest }: EditMemberDialogProps) {
	const t = useTranslator();
	const dialogEl = useRef<HTMLDialogElement>(null);
	const [role, setRole] = useState('');
	const [enabled, setEnabled] = useState(true);
	const [roles, setRoles] = useState<AssignableRole[]>([]);
	// Whether the person may turn this member's access off or on: Bridge's answer, as the member list's.
	const [memberActions, setMemberActions] = useState<MemberActions | null>(null);
	const access = rowActions(memberActions).access;
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [refused, setRefused] = useState<{ heading: string; reason: string } | null>(null);

	// Keep the member's current role listed even when the app no longer has it.
	const current = member?.role;
	const options = !current || roles.some((r) => r.key === current) ? roles : [{ key: current, name: current, assignable: true, reason: null }, ...roles];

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
		setRole(member?.role ?? '');
		setEnabled(member ? !isOff(member) : true);
		setRoles([]);
		setMemberActions(null);
		setError(null);
		setRefused(null);
		void loadRoles();
	}

	async function loadRoles() {
		try {
			// Every role, with whether this person may assign it to this member and why not: Bridge's answer, shown as it is.
			setRoles(await getBridge().team.roles.forAssigning(member ? { memberId: member.id } : {}));
		} catch (err) {
			setError(errorMessage(err, t));
		}
		if (!member) return;
		try {
			setMemberActions(await getBridge().team.members.actions(member.id));
		} catch {
			// The answer is a courtesy: the switch stays, and Bridge decides on save.
		}
	}

	async function submit() {
		if (!member) return;
		const fields: MemberUpdate = {
			...(role && role !== member.role ? { role } : {}),
			...(enabled === isOff(member) ? { enabled } : {}),
		};
		if (Object.keys(fields).length === 0) {
			onclose?.();
			return;
		}
		setLoading(true);
		setError(null);
		setRefused(null);
		try {
			const updated = await getBridge().team.members.update(member.id, fields);
			onupdated?.(updated);
			onclose?.();
		} catch (err) {
			const why = assignRefusal(err);
			setRefused(why);
			setError(why === null ? errorMessage(err, t) : null);
		} finally {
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
						<h3 className="bridge-team-dialog-title">{t('team.edit.heading')}</h3>
						{member ? <p className="bridge-team-dialog-subtitle">{member.user.email}</p> : null}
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

				<div className="bridge-team-form-group">
					<span className="bridge-team-label" id="bridge-edit-role-label">
						{t('team.role')}
					</span>
					<RolePicker id="bridge-edit-role" labelledby="bridge-edit-role-label" roles={options} value={role} onValueChange={setRole} current={member?.role ?? null} disabled={loading} />
				</div>

				<div className="bridge-team-form-group">
					<label className="bridge-team-checkbox-label">
						<input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.currentTarget.checked)} disabled={loading || !access.allowed} />
						<span>{t('team.edit.enabled')}</span>
					</label>
					{access.reason ? (
						<span className="bridge-role-picker-reason" data-bridge-action-reason="">
							{access.reason}
						</span>
					) : null}
				</div>

				{actions ? (
					actions({ loading, onconfirm: () => void submit(), oncancel: onclose })
				) : (
					<div className="bridge-team-dialog-actions">
						<button type="button" className="bridge-btn bridge-btn-secondary" onClick={() => onclose?.()} disabled={loading}>
							{t('team.cancel')}
						</button>
						<button type="button" className="bridge-btn bridge-btn-primary" onClick={() => void submit()} disabled={loading}>
							{loading ? t('team.edit.saving') : t('team.saveChanges')}
						</button>
					</div>
				)}
			</div>
		</dialog>
	);
}
