/**
 * "Check your email" after a social sign-up with an address the provider did not confirm (Facebook): Bridge emailed its
 * own link, as it does after a password sign-up, and the sign-up finishes when it is opened in this browser. This tab is
 * told when another tab of the browser finished it, and goes on signed in too (or says so, when the session did not
 * reach it). It is the same step SignUpForm shows once its link is sent.
 */
import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge, peekConfig } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { onSignUpFinished } from '../../core/link-relay.js';
import { goto } from '../../core/router.js';
import { session } from '../../core/stores.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';

export interface CheckYourEmailProps extends HTMLAttributes<HTMLDivElement> {
	/** The address Bridge emailed the link to. */
	email: string;
	/** Called once signed in. Without it, goes to the return address. */
	onSignIn?: () => void;
	/** Why the address is checked, said above the rest: e.g. a provider that did not confirm it (TBP-1064). @default none */
	reason?: string | null;
	/** Below the text, inside the card: e.g. "Already have an account? Log in" (TBP-1064). */
	footer?: ReactNode;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function CheckYourEmail({ email, onSignIn, reason = null, footer, messages, ...rest }: CheckYourEmailProps) {
	const t = useTranslator(messages);
	const [confirmed, setConfirmed] = useState(false);

	useEffect(() => {
		getBridge();
		const config = peekConfig();
		let stopSession: (() => void) | null = null;
		let stopRelay: (() => void) | null = null;
		if (config !== null && config !== undefined) {
			stopRelay = onSignUpFinished(config.issuer, () => {
				setConfirmed(true);
				stopSession?.();
				let left = false;
				stopSession = session.subscribe((state) => {
					if (left || state.status !== 'signed-in') return;
					left = true;
					if (onSignIn) onSignIn();
					else void goto(config.afterSignIn ?? '/', { invalidateAll: true });
				});
			});
		}
		return () => {
			stopRelay?.();
			stopSession?.();
		};
		// Set up once per mount, as bridge-svelte's onMount.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	return (
		<AuthFormWrapper
			heading={t('signup.successHeading')}
			data-bridge-sign-up-step="sent"
			descriptionSnippet={
				<>
					{reason ? <p className="bridge-step-desc" data-bridge-check-reason="">{reason}</p> : null}
					<p className="bridge-step-desc" data-bridge-sign-up-sent="">{t('signup.successDescription', { email })}</p>
				</>
			}
			{...rest}
		>
			{confirmed ? <Alert variant="success" data-bridge-sign-up-confirmed="">{t('signup.confirmedElsewhere')}</Alert> : null}
			{footer ?? null}
		</AuthFormWrapper>
	);
}
