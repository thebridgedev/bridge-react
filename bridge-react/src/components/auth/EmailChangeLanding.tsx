/**
 * Where the email change's links land, on the app's auth pages and Bridge's hosted page:
 *
 * - `email-change` (`#bridge=email-change&token=…`): the link in the current inbox, then the one in the new inbox. One
 *   button confirms, so a mail scanner that opens links confirms nothing. After the current inbox it says a link is on
 *   its way to the new address, in words that never say whether that address has an account; after the new inbox, that
 *   the change is done.
 * - `email-revert` (`#bridge=email-revert&token=…`): "This wasn't me" in the notice to the old address. It puts the old
 *   address back, signs every device out, and a link to set a new password goes to the old address.
 *
 * Neither needs the person to be signed in. Each link works once.
 */
import { useConfig } from '../../react/hooks.js';
import { isBridgeError } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { me } from '../../core/stores.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { Spinner } from '../shared/Spinner.js';
import { takeEmailLink } from './email-link.js';

export interface EmailChangeLandingProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onError'> {
	/** Which link: the confirmation, or "This wasn't me". */
	kind: 'email-change' | 'email-revert';
	/** The link's token. @default read from the page's address */
	token?: string;
	headingSnippet?: ReactNode;
	/** Called once the link did its work. */
	onDone?: (result: { readonly kind: 'email-change' | 'email-revert'; readonly email?: string; readonly next?: string }) => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

type State = { step: 'ready' } | { step: 'working' } | { step: 'next' } | { step: 'done'; email: string } | { step: 'reverted' } | { step: 'failed'; message: string; kind: string | null };

export function EmailChangeLanding({ kind, token = undefined, headingSnippet, onDone, onError, messages, ...rest }: EmailChangeLandingProps) {
	const t = useTranslator(messages);
	const config = useConfig();
	const authBase = config?.authBase ?? '/auth';

	const [view, setViewState] = useState<State>({ step: 'ready' });
	const viewRef = useRef<State>(view);
	const setView = (next: State) => {
		viewRef.current = next;
		setViewState(next);
	};
	const found = useRef<string | null>(null);

	useMountOnce(() => {
		found.current = token ?? takeEmailLink(kind);
		if (found.current === null) setView({ step: 'failed', message: t('verify.missingLink'), kind: null });
	});

	async function confirm() {
		const link = found.current;
		if (link === null || viewRef.current.step === 'working') return;
		setView({ step: 'working' });
		try {
			if (kind === 'email-revert') {
				const answer = await getBridge().emailChange.revert(link);
				setView({ step: 'reverted' });
				// Every device is signed out, this one too.
				if (getBridge().session.get().status === 'signed-in')
					await getBridge()
						.signOut()
						.catch(() => undefined);
				onDone?.({ kind, next: answer.next });
				return;
			}
			const answer = await getBridge().emailChange.confirm(link);
			if (answer.done) {
				setView({ step: 'done', email: answer.email });
				if (getBridge().session.get().status === 'signed-in') void me.refresh();
				onDone?.({ kind, email: answer.email });
			} else {
				setView({ step: 'next' });
				onDone?.({ kind, next: answer.next });
			}
		} catch (error) {
			setView({ step: 'failed', message: errorMessage(error, t, 'link.error.invalid'), kind: isBridgeError(error) ? error.kind : null });
			onError?.(error);
		}
	}

	return (
		<AuthFormWrapper
			heading={kind === 'email-revert' ? t('emailRevert.heading') : t('emailChange.heading')}
			headingSnippet={headingSnippet}
			data-bridge-email-link={kind}
			data-bridge-email-link-step={view.step}
			data-error-kind={view.step === 'failed' ? (view.kind ?? undefined) : undefined}
			{...rest}
		>
			{view.step === 'working' ? (
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
					<span>{t('emailChange.working')}</span>
				</div>
			) : view.step === 'next' ? (
				<Alert variant="success" data-bridge-email-link-result="">{t('emailChange.next')}</Alert>
			) : view.step === 'done' ? (
				<Alert variant="success" data-bridge-email-link-result="">{t('emailChange.done', { email: view.email })}</Alert>
			) : view.step === 'reverted' ? (
				<Alert variant="success" data-bridge-email-link-result="">{t('emailRevert.done')}</Alert>
			) : view.step === 'failed' ? (
				<Alert variant="error">{view.message}</Alert>
			) : (
				<>
					<p>{kind === 'email-revert' ? t('emailRevert.prompt') : t('emailChange.prompt')}</p>
					<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-email-link-confirm="" onClick={() => void confirm()}>
						{kind === 'email-revert' ? t('emailRevert.confirm') : t('emailChange.confirm')}
					</button>
				</>
			)}
			<div className="bridge-form-footer">
				<a href={`${authBase}/sign-in`} className="bridge-link">{t('action.backToSignIn')}</a>
			</div>
		</AuthFormWrapper>
	);
}
