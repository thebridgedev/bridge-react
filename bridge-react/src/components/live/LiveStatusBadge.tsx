/**
 * A small badge with the Live connection's status, for development builds: `open` (live), `polling` (no socket;
 * checking every few seconds), `connecting`, `closed` or `off`.
 */
import type { HTMLAttributes } from 'react';
import { liveStatus } from '../../core/stores.js';
import { useStore } from '../../react/hooks.js';

export type LiveStatusBadgeProps = HTMLAttributes<HTMLSpanElement>;

const LABELS: Record<string, string> = {
	open: 'Live',
	polling: 'Live (polling)',
	connecting: 'Connecting…',
	closed: 'Live closed',
	off: 'Live off',
};

export function LiveStatusBadge(props: LiveStatusBadgeProps) {
	const status = useStore(liveStatus);
	return (
		<span data-bridge-live-status={status} role="status" {...props}>
			{LABELS[status] ?? status}
		</span>
	);
}
