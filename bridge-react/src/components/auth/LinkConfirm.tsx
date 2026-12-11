/**
 * The page an email link opens: one button. Nothing is used up until it is pressed, so a mail scanner that opens the
 * link first spoils nothing. The label names what the button does ("Confirm my email", "Sign in").
 */
import type { HTMLAttributes, ReactNode } from 'react';
import type { BridgeMessages } from '../../core/config.js';
import { useTranslator } from '../../react/translator.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { NoReferrer } from '../shared/NoReferrer.js';
import { Spinner } from '../shared/Spinner.js';

export interface LinkConfirmProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
	heading: string | null;
	headingSnippet?: ReactNode;
	label: string;
	/** The line above the button: what pressing it does. "Press the button below to go on." unless given (TBP-1087). */
	description?: string;
	busy?: boolean;
	onconfirm: () => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function LinkConfirm({ heading, headingSnippet, label, description = undefined, busy = false, onconfirm, messages, ...rest }: LinkConfirmProps) {
	const t = useTranslator(messages);
	return (
		<>
			<NoReferrer />
			<AuthFormWrapper heading={heading} headingSnippet={headingSnippet} data-bridge-link="confirm" {...rest}>
				{/* A line apart from the button below it (TBP-1087): the step description's own space. */}
				<p className="bridge-step-desc" data-bridge-link-description="">{description ?? t('link.press')}</p>
				<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-link-confirm="" disabled={busy} onClick={onconfirm}>
					{busy ? <Spinner size={16} /> : null}
					{label}
				</button>
			</AuthFormWrapper>
		</>
	);
}
