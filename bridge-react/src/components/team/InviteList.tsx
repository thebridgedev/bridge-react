/**
 * The workspace's pending invites. Someone who may manage the team (the `teamManage` flag) can send one again (the old
 * link stops working) or revoke it. The list fetches again on Live notices about accounts.
 */
import type { Invite } from '@nebulr-group/bridge-auth-core';
import { useMemo, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import { canManageTeam } from '../../core/flags.js';
import { errorMessage } from '../../core/i18n.js';
import { resource } from '../../core/stores.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';

export interface InviteListProps extends HTMLAttributes<HTMLDivElement> {
	onError?: (error: unknown) => void;
}

// Accepted, revoked and expired invites are history, not pending.
const DONE = new Set(['accepted', 'revoked', 'expired']);

function day(iso: string): string {
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString();
}

export function InviteList({ onError, ...rest }: InviteListProps) {
	const t = useTranslator();
	const canManageStore = useMemo(() => canManageTeam(), []);
	const canManage = useStore(canManageStore);
	const invitesStore = useMemo(() => resource((client) => client.team.invites.list(), ['accounts.']), []);
	const invites = useStore(invitesStore);

	const pending = (invites.value ?? []).filter((invite) => !DONE.has(invite.state));
	const loadingList = invites.value === null && invites.error === null;

	const [busyId, setBusyId] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);

	async function act(invite: Invite, run: () => Promise<unknown>, done: string) {
		setBusyId(invite.id);
		setFailure(null);
		setNotice(null);
		try {
			await run();
			setNotice(done);
			await invitesStore.refresh();
		} catch (error) {
			setFailure(errorMessage(error, t));
			onError?.(error);
		} finally {
			setBusyId(null);
		}
	}

	function resend(invite: Invite) {
		const fields = invite.role ? { email: invite.email, role: invite.role } : { email: invite.email };
		void act(invite, () => getBridge().team.invites.create(fields), t('team.invites.resent', { email: invite.email }));
	}

	function revoke(invite: Invite) {
		void act(invite, () => getBridge().team.invites.revoke(invite.id), t('team.invites.revoked', { email: invite.email }));
	}

	return (
		<div data-bridge-team-invites="" data-loading={invites.loading} {...rest}>
			<div className="bridge-team-users-header">
				<h3 className="bridge-team-users-title">{t('team.invites.heading')}</h3>
			</div>

			{failure ? (
				<div className="bridge-team-alert">
					<Alert variant="error">{failure}</Alert>
				</div>
			) : invites.error ? (
				<div className="bridge-team-alert">
					<Alert variant="error">{errorMessage(invites.error, t)}</Alert>
				</div>
			) : null}
			{notice ? (
				<div className="bridge-team-alert">
					<Alert variant="success">{notice}</Alert>
				</div>
			) : null}

			{loadingList ? (
				<div className="bridge-team-loading">
					<Spinner size={32} />
					<span>{t('team.invites.loading')}</span>
				</div>
			) : invites.value !== null && pending.length === 0 ? (
				<div className="bridge-team-empty">
					<p>{t('team.invites.empty')}</p>
				</div>
			) : pending.length > 0 ? (
				<div className="bridge-team-table-wrapper">
					<table className="bridge-team-table">
						<thead>
							<tr>
								<th>{t('team.email')}</th>
								<th>{t('team.role')}</th>
								<th>{t('team.invites.expires')}</th>
								{canManage ? <th></th> : null}
							</tr>
						</thead>
						<tbody>
							{pending.map((invite) => {
								const busy = busyId === invite.id;
								return (
									<tr key={invite.id} data-invite-id={invite.id} data-state={invite.state} data-loading={busy}>
										<td>
											<span className="bridge-team-user-email">{invite.email}</span>
										</td>
										<td>
											<span className="bridge-team-badge">{invite.role || '—'}</span>
										</td>
										<td>{day(invite.expiresAt)}</td>
										{canManage ? (
											<td className="bridge-team-actions-cell">
												<div className="bridge-team-actions" data-bridge-team-actions="">
													<button type="button" className="bridge-btn bridge-btn-secondary" disabled={busyId !== null} onClick={() => resend(invite)}>
														{t('team.invites.resend')}
													</button>
													<button type="button" className="bridge-btn-danger-sm" data-variant="danger" disabled={busyId !== null} onClick={() => revoke(invite)}>
														{t('team.invites.revoke')}
													</button>
												</div>
											</td>
										) : null}
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			) : null}
		</div>
	);
}
