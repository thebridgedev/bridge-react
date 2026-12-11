/**
 * The team panel: members, pending invites, workspace settings and the person's own profile, as tabs. The Invites tab
 * shows only for someone who may manage the team (the `teamManage` flag). The Activity tab (the workspace's audit log)
 * shows only when the app turns it on (`showActivityTab`), and then only to those who may read the workspace's activity
 * (the `auditRead` flag: by default Owner and Admin). `tabBar` replaces the tabs.
 */
import { useMemo, useState, type HTMLAttributes, type ReactNode } from 'react';
import { canManageTeam, canReadActivity } from '../../core/flags.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { ActivityList } from './ActivityList.js';
import { InviteList } from './InviteList.js';
import { MemberList } from './MemberList.js';
import { ProfileForm } from './ProfileForm.js';
import { WorkspaceForm } from './WorkspaceForm.js';

export type TeamTabId = 'members' | 'invites' | 'activity' | 'workspace' | 'profile';
export type TeamTab = { id: TeamTabId; label: string };

export interface TeamPanelProps extends HTMLAttributes<HTMLDivElement> {
	defaultTab?: TeamTabId;
	showInvitesTab?: boolean;
	showWorkspaceTab?: boolean;
	showProfileTab?: boolean;
	/** The workspace's activity: who did what, and when. Off unless the app turns it on; shown on the `auditRead` flag. */
	showActivityTab?: boolean;
	onError?: (error: unknown) => void;
	tabBar?: (bar: { tabs: TeamTab[]; activeTab: string; setTab: (id: string) => void }) => ReactNode;
}

export function TeamPanel({ defaultTab = 'members', showInvitesTab = true, showWorkspaceTab = true, showProfileTab = true, showActivityTab = false, onError, tabBar, ...rest }: TeamPanelProps) {
	const t = useTranslator();
	const canManageStore = useMemo(() => canManageTeam(), []);
	const canReadStore = useMemo(() => canReadActivity(), []);
	const canManage = useStore(canManageStore);
	const canRead = useStore(canReadStore);

	const [chosen, setChosen] = useState<TeamTabId>(defaultTab);

	const tabs = [
		{ id: 'members', label: t('team.tab.members') } as TeamTab,
		showInvitesTab && canManage && ({ id: 'invites', label: t('team.tab.invites') } as TeamTab),
		showActivityTab && canRead && ({ id: 'activity', label: t('team.tab.activity') } as TeamTab),
		showWorkspaceTab && ({ id: 'workspace', label: t('team.tab.workspace') } as TeamTab),
		showProfileTab && ({ id: 'profile', label: t('team.tab.profile') } as TeamTab),
	].filter((tab): tab is TeamTab => Boolean(tab));

	// A tab that is no longer offered (its flag turned off) falls back to the first.
	const activeTab = tabs.some((tab) => tab.id === chosen) ? chosen : (tabs[0] as TeamTab).id;

	function setTab(id: string) {
		if (tabs.some((tab) => tab.id === id)) setChosen(id as TeamTabId);
	}

	return (
		<div data-bridge-team-panel="" {...rest}>
			{tabs.length > 1 ? (
				tabBar ? (
					tabBar({ tabs, activeTab, setTab })
				) : (
					<nav className="bridge-team-tabs">
						{tabs.map((tab) => (
							<button key={tab.id} type="button" className="bridge-team-tab" data-active={activeTab === tab.id} onClick={() => setTab(tab.id)}>
								{tab.label}
							</button>
						))}
					</nav>
				)
			) : null}

			<div className="bridge-team-tab-content">
				{activeTab === 'members' ? (
					<MemberList onError={onError} />
				) : activeTab === 'invites' ? (
					<InviteList onError={onError} />
				) : activeTab === 'activity' ? (
					<ActivityList onError={onError} />
				) : activeTab === 'workspace' ? (
					<WorkspaceForm onError={onError} />
				) : activeTab === 'profile' ? (
					<ProfileForm onError={onError} />
				) : null}
			</div>
		</div>
	);
}
