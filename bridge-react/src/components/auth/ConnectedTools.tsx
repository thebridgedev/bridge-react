/**
 * The signed-in person's connected devices and tools, for the Security settings: each AI assistant, command-line tool
 * and device (a TV, by its name) signed in to their account, with its name, kind, workspace, when it connected and was
 * last used, and Disconnect, at once with no confirm (TBP-1216: it can no longer renew, its calls are refused, and
 * signing it in again is a new code away). Browser sessions are not listed here. A server that does not say which
 * sessions are tools: the section is not shown.
 */
import { useRef, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';
import { toolRows, withoutTool, type ListedSession, type ToolRow } from './connected-tools.js';

export interface ConnectedToolsProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onChange' | 'onError'> {
	/** Heading above the list. @default "Connected devices and tools"; `null` for none */
	heading?: string | null;
	/** Called after a tool was disconnected. */
	onChange?: (tools: readonly ToolRow[]) => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

const date = (value: string | null) => (value === null ? '' : new Date(value).toLocaleDateString());

export function ConnectedTools({ heading = undefined, onChange, onError, messages, className, ...rest }: ConnectedToolsProps) {
	const t = useTranslator(messages);
	const [tools, setTools] = useState<ToolRow[] | null>(null);
	const [shown, setShown] = useState(true);
	const [busy, setBusy] = useState(false);
	const busyRef = useRef(false);
	const [failure, setFailure] = useState<string | null>(null);
	/** The tool being disconnected. */
	const [ending, setEnding] = useState<string | null>(null);

	useMountOnce(async () => {
		try {
			const rows = toolRows((await getBridge().sessions.list()) as readonly ListedSession[]);
			if (rows === null) setShown(false);
			else setTools(rows);
		} catch (error) {
			setShown(false);
			onError?.(error);
		}
	});

	async function disconnect(tool: ToolRow) {
		if (busyRef.current) return;
		busyRef.current = true;
		setBusy(true);
		setEnding(tool.id);
		setFailure(null);
		try {
			await getBridge().sessions.end(tool.id);
			const next = withoutTool(tools ?? [], tool.id);
			setTools(next);
			onChange?.(next);
		} catch (error) {
			setFailure(errorMessage(error, t));
			onError?.(error);
		} finally {
			busyRef.current = false;
			setBusy(false);
			setEnding(null);
		}
	}

	if (!shown) return null;
	return (
		<div className={`bridge-connected-tools ${className ?? ''}`} data-bridge-connected-tools="" {...rest}>
			{heading !== null ? <h3>{heading ?? t('tools.heading')}</h3> : null}
			<p className="bridge-passkey-meta">{t('tools.intro')}</p>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			{tools === null ? (
				<Spinner size={16} />
			) : tools.length === 0 ? (
				<p data-bridge-connected-tools-empty="">{t('tools.empty')}</p>
			) : (
				<ul className="bridge-passkey-list">
					{tools.map((tool) => (
						<li key={tool.id} data-bridge-connected-tool={tool.id} data-kind={tool.kind}>
							<div>
								<strong>{tool.name}</strong>
								<div className="bridge-passkey-meta">
									{[tool.kind === 'assistant' ? t('tools.assistant') : tool.kind === 'device' ? t('tools.device') : t('tools.cli'), tool.workspace, t('tools.connected', { date: date(tool.signedInAt) }), tool.lastUsedAt === null ? null : t('tools.lastUsed', { date: date(tool.lastUsedAt) })].filter(Boolean).join(' · ')}
								</div>
							</div>
							<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-connected-tool-disconnect="" onClick={() => void disconnect(tool)} disabled={busy}>
								{ending === tool.id ? <Spinner size={16} /> : null} {t('tools.disconnect')}
							</button>
						</li>
					))}
				</ul>
			)}
		</div>
	);
}
