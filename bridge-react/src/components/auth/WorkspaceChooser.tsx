/**
 * The workspace list, for two moments:
 *
 * - **At sign-in**, when the person belongs to several: pass the step's `workspaces` and `onChoose`. SignInForm,
 *   VerifyEmail and the hand-off page do this for you.
 * - **To switch** while signed in: pass nothing. It lists the person's workspaces and moves the session (every tab
 *   follows) on a click.
 *
 * Each row renders as a button; `workspaceItem` replaces a row.
 */
import type { WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import { Fragment, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { session, workspaces as myWorkspacesStore } from '../../core/stores.js';
import { useStore } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';

/** One row of the list. */
export interface WorkspaceRow {
	readonly id: string;
	readonly name: string | null;
	readonly logo: string | null;
	/** A step this SDK cannot do yet, so the row cannot be chosen; `required_connection` goes through the company's login. */
	readonly needs?: string;
	/** The workspace requires its company login: shown with a lock. */
	readonly companyLogin?: boolean;
}

export interface WorkspaceChooserProps extends HTMLAttributes<HTMLDivElement> {
	/** The sign-in step's workspaces. Leave out to switch between the person's own. */
	workspaces?: readonly WorkspaceChoice[];
	/** Called with the chosen id at sign-in. Resolve when the step is done. */
	onChoose?: (workspaceId: string) => Promise<void>;
	/** Called after a switch. */
	onSwitch?: (workspaceId: string) => void;
	workspaceItem?: (item: { workspace: WorkspaceRow; isActive: boolean; isLoading: boolean; onSelect: () => void }) => ReactNode;
	messages?: BridgeMessages;
}

export function WorkspaceChooser({ workspaces, onChoose, onSwitch, workspaceItem, messages, ...rest }: WorkspaceChooserProps) {
	const t = useTranslator(messages);
	const myWorkspaces = useStore(myWorkspacesStore);
	const currentSession = useStore(session);
	const choosing = workspaces !== undefined;
	const rows: readonly WorkspaceRow[] = choosing ? (workspaces ?? []) : (myWorkspaces.value ?? []).map((w) => ({ id: w.id, name: w.name, logo: w.logo }));
	const loadingList = !choosing && myWorkspaces.value === null && myWorkspaces.error === null;
	const currentId = currentSession.status === 'signed-in' && !choosing ? (currentSession.workspace?.id ?? null) : null;

	const [busyId, setBusyId] = useState<string | null>(null);
	const busy = useRef<string | null>(null);
	const [failure, setFailure] = useState<string | null>(null);

	/**
	 * A row a person can choose: one needing nothing, its company's login, which SignInForm starts, a code by email, which
	 * Bridge sends when it is chosen (TBP-998), or a second step, which Bridge asks for (or has set up) when it is chosen
	 * (TBP-1078: such rows were disabled, so a required second step left a list where nothing could be opened).
	 */
	const choosable = (row: WorkspaceRow) => row.needs === undefined || row.needs === 'required_connection' || row.needs === 'email_code' || row.needs === 'second_step';

	async function select(row: WorkspaceRow) {
		if (busy.current !== null || !choosable(row)) return;
		setFailure(null);
		busy.current = row.id;
		setBusyId(row.id);
		try {
			if (choosing) {
				await onChoose?.(row.id);
			} else {
				if (row.id !== currentId) await getBridge().workspaces.switch(row.id);
				onSwitch?.(row.id);
			}
		} catch (error) {
			setFailure(errorMessage(error, t, choosing ? 'workspace.error.select' : 'workspace.error.switch'));
		} finally {
			busy.current = null;
			setBusyId(null);
		}
	}

	const initial = (name: string | null) => (name ?? '?').trim().charAt(0).toUpperCase() || '?';

	return (
		<div data-bridge-workspace-selector="" data-loading-list={loadingList} {...rest}>
			{failure ? (
				<Alert variant="error">{failure}</Alert>
			) : !choosing && myWorkspaces.error ? (
				<Alert variant="error">{errorMessage(myWorkspaces.error, t, 'workspace.error.load')}</Alert>
			) : null}

			{loadingList ? (
				<div data-bridge-workspace-loading="">
					<Spinner size={24} />
				</div>
			) : rows.length === 0 ? (
				<p className="bridge-step-desc" data-bridge-workspace-empty="">{t('workspace.empty')}</p>
			) : (
				<div data-bridge-workspace-list="">
					{rows.map((row) => {
						const isActive = row.id === currentId;
						const isLoading = busyId === row.id;
						if (workspaceItem) return <Fragment key={row.id}>{workspaceItem({ workspace: row, isActive, isLoading, onSelect: () => void select(row) })}</Fragment>;
						return (
							<button
								key={row.id}
								type="button"
								data-bridge-workspace-item=""
								data-workspace-id={row.id}
								data-active={isActive}
								data-loading={isLoading}
								data-company-login={row.companyLogin === true}
								disabled={busyId !== null || !choosable(row)}
								title={!choosable(row) ? t('login.error.unsupportedStep') : undefined}
								onClick={() => void select(row)}
							>
								<span data-bridge-workspace-avatar="">{row.logo ? <img src={row.logo} alt="" /> : initial(row.name)}</span>
								<span data-bridge-workspace-info="">
									<span data-bridge-workspace-name="">{row.name ?? row.id}</span>
									{isActive ? <span data-bridge-workspace-user="">{t('workspace.current')}</span> : null}
									{!choosable(row) ? <span data-bridge-workspace-why="">{t('login.error.unsupportedStep')}</span> : null}
									{row.companyLogin === true ? (
										<span data-bridge-workspace-lock="" aria-label={t('company.requires', { company: row.name ?? '' })}>
											🔒 {t('company.requires', { company: row.name ?? '' })}
										</span>
									) : null}
								</span>
								{isLoading ? <Spinner size={18} /> : null}
							</button>
						);
					})}
				</div>
			)}
		</div>
	);
}
