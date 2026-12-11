/**
 * The workspace's members, with search. Someone who may manage the team (the `teamManage` flag) also gets Add Member and
 * each row's actions: edit, enable or disable, and remove. Bridge decides every change; a refusal shows its message. The
 * list fetches again on Live notices about accounts.
 */
import type { Member, MemberActions } from '@nebulr-group/bridge-auth-core';
import { useEffect, useMemo, useRef, useState, type HTMLAttributes, type MouseEvent as ReactMouseEvent } from 'react';
import { getBridge } from '../../core/client.js';
import { canManageTeam } from '../../core/flags.js';
import { errorMessage } from '../../core/i18n.js';
import { resource } from '../../core/stores.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { rowActions } from './actions.js';
import { ConfirmDialog } from './ConfirmDialog.js';
import { EditMemberDialog } from './EditMemberDialog.js';
import { InviteDialog } from './InviteDialog.js';
import { assignRefusal } from './refusal.js';

export interface MemberListProps extends HTMLAttributes<HTMLDivElement> {
	onError?: (error: unknown) => void;
}

const PAGE = 100;
const MAX = 500;

const nameOf = (m: Member) => [m.user.firstName, m.user.lastName].filter((part) => part && part.trim() !== '').join(' ') || m.user.email;

// A member whose access is off reads as disabled or suspended.
const isOff = (m: Member) => m.status === 'disabled' || m.status === 'suspended';

export function MemberList({ onError, ...rest }: MemberListProps) {
	const t = useTranslator();
	const canManageStore = useMemo(() => canManageTeam(), []);
	const canManage = useStore(canManageStore);

	const [search, setSearch] = useState('');
	const [query, setQuery] = useState('');
	const [limit, setLimit] = useState(PAGE);
	// The list reads the search and the page size as they are when it fetches.
	const asked = useRef({ limit: PAGE, query: '' });
	const list = useMemo(() => resource((client) => client.team.members.list({ limit: asked.current.limit, search: asked.current.query || undefined }), ['accounts.']), []);
	const listed = useStore(list);

	const members = listed.value ?? [];
	const loadingList = listed.value === null && listed.error === null;
	const hasMore = members.length >= limit && limit < MAX;

	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	useEffect(() => () => clearTimeout(timer.current), []);

	function onSearch(value: string) {
		setSearch(value);
		clearTimeout(timer.current);
		timer.current = setTimeout(() => {
			const next = value.trim();
			asked.current = { ...asked.current, query: next };
			setQuery(next);
			void list.refresh();
		}, 250);
	}

	function showMore() {
		const next = Math.min(MAX, limit + PAGE);
		asked.current = { ...asked.current, limit: next };
		setLimit(next);
		void list.refresh();
	}

	const [openMenu, setOpenMenu] = useState<string | null>(null);
	const [busyId, setBusyId] = useState<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	const [inviting, setInviting] = useState(false);
	const [editing, setEditing] = useState<Member | null>(null);
	const [removing, setRemoving] = useState<Member | null>(null);
	const removingId = useRef<string | null>(null);
	const [removeDetail, setRemoveDetail] = useState<string | null>(null);
	const [removeError, setRemoveError] = useState<string | null>(null);
	const [removeBusy, setRemoveBusy] = useState(false);

	function statusLabel(m: Member): string {
		if (isOff(m)) return t('team.status.disabled');
		if (m.status === 'active') return t('team.status.active');
		if (m.status === 'invited') return t('team.status.invited');
		// Any other status Bridge names reads as its own words.
		const words = m.status.replace(/_/g, ' ');
		return words.charAt(0).toUpperCase() + words.slice(1);
	}

	/** The counts in a deletion preview as one line, or null when it has none. */
	function previewLine(preview: unknown): string | null {
		if (preview === null || typeof preview !== 'object') return null;
		const p = preview as Record<string, unknown>;
		const isObject = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object';
		const source = [p['affects'], p['counts']].find(isObject) ?? p;
		const parts = Object.entries(source)
			.filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0)
			.map(([key, n]) => `${n.toLocaleString()} ${key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase()}`);
		// The counted things are Bridge's own names for them, as words.
		return parts.length > 0 ? t('team.remove.alsoRemoves', { items: parts.join(', ') }) : null;
	}

	function fail(error: unknown): string {
		onError?.(error);
		// A refusal Bridge words for people (a member not theirs to act on): its heading and plain reason, not the keys.
		const refused = assignRefusal(error);
		return refused === null ? errorMessage(error, t) : `${refused.heading}. ${refused.reason}`;
	}

	// What the person may do to the member whose menu is open: Bridge's answer, asked each time a menu opens.
	const [menuActions, setMenuActions] = useState<{ id: string; actions: MemberActions | null } | null>(null);
	const menuFor = useRef<string | null>(null);
	const row = rowActions(menuActions?.id === openMenu ? menuActions?.actions : null);

	async function loadActions(member: Member) {
		menuFor.current = member.id;
		setMenuActions({ id: member.id, actions: null });
		try {
			const actions = await getBridge().team.members.actions(member.id);
			if (menuFor.current === member.id) setMenuActions({ id: member.id, actions });
		} catch {
			// The answer is a courtesy: every action stays, and Bridge decides on save.
		}
	}

	// Where the open menu sits on the screen: fixed under its button, so the table's scrolling box never cuts it off.
	const [menuAt, setMenuAt] = useState<{ top: number; right: number } | null>(null);

	function toggleMenu(event: ReactMouseEvent<HTMLButtonElement>, member: Member) {
		event.stopPropagation();
		event.nativeEvent.stopImmediatePropagation();
		const next = openMenu === member.id ? null : member.id;
		setOpenMenu(next);
		const box = event.currentTarget.getBoundingClientRect();
		setMenuAt({ top: box.bottom + 4, right: Math.max(0, window.innerWidth - box.right) });
		if (next !== null) void loadActions(member);
	}

	useEffect(() => {
		const close = () => setOpenMenu(null);
		document.addEventListener('click', close);
		window.addEventListener('resize', close);
		window.addEventListener('scroll', close);
		return () => {
			document.removeEventListener('click', close);
			window.removeEventListener('resize', close);
			window.removeEventListener('scroll', close);
		};
	}, []);

	function openEdit(member: Member) {
		setOpenMenu(null);
		setEditing(member);
	}

	async function setEnabled(member: Member, enabled: boolean) {
		setOpenMenu(null);
		setFailure(null);
		setBusyId(member.id);
		try {
			await getBridge().team.members.update(member.id, { enabled });
			await list.refresh();
		} catch (error) {
			setFailure(fail(error));
		} finally {
			setBusyId(null);
		}
	}

	async function openRemove(member: Member) {
		setOpenMenu(null);
		removingId.current = member.id;
		setRemoving(member);
		setRemoveDetail(null);
		setRemoveError(null);
		try {
			const preview = await getBridge().team.members.deletionPreview(member.id);
			if (removingId.current === member.id) setRemoveDetail(previewLine(preview));
		} catch {
			// The preview is a courtesy: the removal itself reports a refusal.
		}
	}

	async function confirmRemove() {
		if (removing === null) return;
		const id = removing.id;
		setRemoveBusy(true);
		setRemoveError(null);
		try {
			await getBridge().team.members.remove(id);
			removingId.current = null;
			setRemoving(null);
			await list.refresh();
		} catch (error) {
			setRemoveError(fail(error));
		} finally {
			setRemoveBusy(false);
		}
	}

	const addButton = (label: string) => (
		<button type="button" className="bridge-btn bridge-btn-primary" onClick={() => setInviting(true)}>
			{label}
		</button>
	);

	return (
		<>
			<div data-bridge-team-users="" data-loading={listed.loading} {...rest}>
				<div className="bridge-team-users-header">
					<h3 className="bridge-team-users-title">{t('team.members.heading')}</h3>
					{canManage ? addButton(t('team.members.add')) : null}
				</div>

				<div className="bridge-team-form-group">
					<input type="search" className="bridge-input" data-bridge-team-search="" placeholder={t('team.members.search')} aria-label={t('team.members.search')} value={search} onChange={(e) => onSearch(e.currentTarget.value)} />
				</div>

				{failure ? (
					<div className="bridge-team-alert">
						<Alert variant="error">{failure}</Alert>
					</div>
				) : listed.error ? (
					<div className="bridge-team-alert">
						<Alert variant="error">{errorMessage(listed.error, t)}</Alert>
					</div>
				) : null}

				{loadingList ? (
					<div className="bridge-team-loading">
						<Spinner size={32} />
						<span>{t('team.members.loading')}</span>
					</div>
				) : listed.value !== null && members.length === 0 ? (
					<div className="bridge-team-empty">
						{query ? (
							<p>{t('team.members.noMatch')}</p>
						) : (
							<>
								<p>{t('team.members.empty')}</p>
								{canManage ? addButton(t('team.members.addFirst')) : null}
							</>
						)}
					</div>
				) : members.length > 0 ? (
					<>
						<div className="bridge-team-table-wrapper">
							<table className="bridge-team-table">
								<thead>
									<tr>
										<th>{t('team.members.user')}</th>
										<th>{t('team.role')}</th>
										<th>{t('team.members.status')}</th>
										{canManage ? <th></th> : null}
									</tr>
								</thead>
								<tbody>
									{members.map((member) => {
										const off = isOff(member);
										return (
											<tr key={member.id} data-member-id={member.id} data-loading={busyId === member.id}>
												<td>
													<div className="bridge-team-user-cell">
														<div className="bridge-team-user-name">{nameOf(member)}</div>
														<div className="bridge-team-user-email">{member.user.email}</div>
													</div>
												</td>
												<td>
													<span className="bridge-team-badge">{member.role || '—'}</span>
												</td>
												<td>
													<span className="bridge-team-status" data-state={off ? 'disabled' : member.status}>
														{statusLabel(member)}
													</span>
												</td>
												{canManage ? (
													<td className="bridge-team-actions-cell">
														<div className="bridge-team-actions" data-bridge-team-actions="">
															<button type="button" className="bridge-team-actions-trigger" aria-label={t('team.members.actions')} aria-expanded={openMenu === member.id} disabled={busyId === member.id} onClick={(e) => toggleMenu(e, member)}>
																<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
																	<circle cx="8" cy="3" r="1.5" />
																	<circle cx="8" cy="8" r="1.5" />
																	<circle cx="8" cy="13" r="1.5" />
																</svg>
															</button>
															{openMenu === member.id ? (
																<div className="bridge-team-actions-menu" data-fixed={menuAt !== null} style={menuAt ? { position: 'fixed', top: `${menuAt.top}px`, right: `${menuAt.right}px` } : undefined}>
																	<button type="button" className="bridge-team-actions-item" data-bridge-action="edit" disabled={!row.edit.allowed} onClick={() => openEdit(member)}>
																		{t('team.members.edit')}
																		{row.edit.reason ? (
																			<span className="bridge-team-actions-reason" data-bridge-action-reason="">
																				{row.edit.reason}
																			</span>
																		) : null}
																	</button>
																	<button type="button" className="bridge-team-actions-item" data-bridge-action="access" disabled={!row.access.allowed} onClick={() => void setEnabled(member, off)}>
																		{off ? t('team.members.enable') : t('team.members.disable')}
																		{row.access.reason ? (
																			<span className="bridge-team-actions-reason" data-bridge-action-reason="">
																				{row.access.reason}
																			</span>
																		) : null}
																	</button>
																	<button type="button" className="bridge-team-actions-item bridge-team-actions-item--danger" data-variant="danger" data-bridge-action="remove" disabled={!row.remove.allowed} onClick={() => void openRemove(member)}>
																		{t('team.members.remove')}
																		{row.remove.reason ? (
																			<span className="bridge-team-actions-reason" data-bridge-action-reason="">
																				{row.remove.reason}
																			</span>
																		) : null}
																	</button>
																</div>
															) : null}
														</div>
													</td>
												) : null}
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
						{hasMore ? (
							<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-team-more="" disabled={listed.loading} onClick={showMore}>
								{t('team.showMore')}
							</button>
						) : null}
					</>
				) : null}
			</div>

			{canManage ? (
				<>
					<InviteDialog open={inviting} onclose={() => setInviting(false)} oninvited={() => void list.refresh()} />

					<EditMemberDialog open={editing !== null} member={editing} onclose={() => setEditing(null)} onupdated={() => void list.refresh()} />

					<ConfirmDialog
						open={removing !== null}
						title={t('team.remove.title')}
						message={t('team.remove.message', { name: removing ? nameOf(removing) : t('team.remove.thisMember') })}
						detail={removeDetail}
						error={removeError}
						confirmLabel={t('team.members.remove')}
						variant="danger"
						loading={removeBusy}
						onconfirm={() => void confirmRemove()}
						oncancel={() => {
							removingId.current = null;
							setRemoving(null);
						}}
					/>
				</>
			) : null}
		</>
	);
}
