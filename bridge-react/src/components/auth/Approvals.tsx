/**
 * The signed-in person's approval requests, for the app's own pages: agents acting for them (an AI assistant, the app's
 * command-line tool, or the app itself) ask before a sensitive action, such as sending 230 invoices. Each request names
 * the agent, what it wants to do and the workspace, with Approve and Deny, one tap each; past requests show how they were
 * answered. It looks again every few seconds while a request waits, and when the tab comes back. Bridge decides who may
 * answer: only the person, in their own session of the app, never an assistant's or a tool's.
 */
import { useEffect, useRef, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage, type BridgeMessageKey } from '../../core/i18n.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { approvalRows, withAnswer, type ApprovalRow, type ListedApproval } from './approval-rows.js';

export interface ApprovalsProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onError'> {
	/** Heading above the list. @default "Approval requests"; `null` for none */
	heading?: string | null;
	/** Show only the waiting requests. @default false */
	pendingOnly?: boolean;
	/** How often to look again while a request waits, in ms; 0 never. @default 5000 */
	refreshMs?: number;
	/** Called after the person answered one. */
	onAnswer?: (approval: ApprovalRow) => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function Approvals({ heading = undefined, pendingOnly = false, refreshMs = 5000, onAnswer, onError, messages, className, ...rest }: ApprovalsProps) {
	const t = useTranslator(messages);
	const [rows, setRowsState] = useState<ApprovalRow[] | null>(null);
	const rowsRef = useRef<ApprovalRow[] | null>(null);
	const setRows = (next: ApprovalRow[] | null) => {
		rowsRef.current = next;
		setRowsState(next);
	};
	const [busy, setBusyState] = useState<string | null>(null);
	const busyRef = useRef<string | null>(null);
	const setBusy = (next: string | null) => {
		busyRef.current = next;
		setBusyState(next);
	};
	const [failure, setFailure] = useState<string | null>(null);
	const onErrorRef = useRef(onError);
	onErrorRef.current = onError;

	const shown = rows === null ? null : pendingOnly ? rows.filter((each) => each.status === 'pending') : rows;
	const agentKind = (row: ApprovalRow) => (row.agentKind === 'assistant' ? t('approvals.agent.assistant') : row.agentKind === 'cli' ? t('approvals.agent.cli') : t('approvals.agent.app'));

	async function load() {
		try {
			const answer = (await getBridge().approvals.list()) as { approvals: readonly ListedApproval[] };
			setRows(approvalRows(answer.approvals));
		} catch (error) {
			if (rowsRef.current === null) setRows([]);
			onErrorRef.current?.(error);
		}
	}

	useEffect(() => {
		void load();
		const visible = () => {
			if (document.visibilityState === 'visible') void load();
		};
		const timer =
			refreshMs > 0
				? setInterval(() => {
						if (rowsRef.current?.some((each) => each.status === 'pending') && document.visibilityState === 'visible') void load();
					}, refreshMs)
				: null;
		document.addEventListener('visibilitychange', visible);
		return () => {
			if (timer !== null) clearInterval(timer);
			document.removeEventListener('visibilitychange', visible);
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [refreshMs]);

	async function answer(row: ApprovalRow, approve: boolean) {
		if (busyRef.current !== null) return;
		setBusy(row.id);
		setFailure(null);
		try {
			const answered = (await getBridge().approvals.answer(row.id, approve)) as { approval: ListedApproval };
			const next = withAnswer(rowsRef.current ?? [], answered.approval);
			setRows(next);
			const updated = next.find((each) => each.id === row.id);
			if (updated !== undefined) onAnswer?.(updated);
		} catch (error) {
			setFailure(errorMessage(error, t));
			onError?.(error);
			await load();
		} finally {
			setBusy(null);
		}
	}

	return (
		<div className={`bridge-approvals ${className ?? ''}`} data-bridge-approvals="" {...rest}>
			{heading !== null ? <h3>{heading ?? t('approvals.heading')}</h3> : null}
			<p className="bridge-passkey-meta">{t('approvals.intro')}</p>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			{shown === null ? (
				<Spinner size={16} />
			) : shown.length === 0 ? (
				<p data-bridge-approvals-empty="">{t('approvals.empty')}</p>
			) : (
				<ul className="bridge-passkey-list">
					{shown.map((row) => (
						<li key={row.id} data-bridge-approval={row.id} data-status={row.status} data-action={row.action}>
							<div>
								<strong data-bridge-approval-agent="">{t('approvals.asks', { agent: row.agent })}</strong>
								<p data-bridge-approval-message="">{row.message}</p>
								<div className="bridge-passkey-meta">{[agentKind(row), row.workspace === null ? null : t('approvals.workspace', { name: row.workspace }), new Date(row.requestedAt).toLocaleString()].filter(Boolean).join(' · ')}</div>
								{row.status !== 'pending' ? (
									<div className="bridge-passkey-meta" data-bridge-approval-status="">
										{t(`approvals.status.${row.status}` as BridgeMessageKey)}
									</div>
								) : null}
							</div>
							{row.status === 'pending' ? (
								<div>
									<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-approval-approve="" onClick={() => void answer(row, true)} disabled={busy !== null}>
										{busy === row.id ? <Spinner size={16} /> : null} {t('approvals.approve')}
									</button>{' '}
									<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-approval-deny="" onClick={() => void answer(row, false)} disabled={busy !== null}>
										{t('approvals.deny')}
									</button>
								</div>
							) : null}
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
