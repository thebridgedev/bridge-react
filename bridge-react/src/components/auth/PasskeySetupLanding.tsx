/**
 * Sets up a passkey from an emailed link, on the device that asked for it, then signs the person in. The browser's
 * dialog opens only on a click, as Safari asks. Opened on another device it says so, and the link still works on the
 * right one. The link works once.
 */
import { useConfig } from '../../react/hooks.js';
import { isBridgeError, type SignInStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { previewLink } from '../../core/link-preview.js';
import { goto } from '../../core/router.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { NoReferrer } from '../shared/NoReferrer.js';
import { Spinner } from '../shared/Spinner.js';
import { takeEmailLink } from './email-link.js';
import { LinkGone } from './LinkGone.js';
import { SecondStepForm } from './SecondStepForm.js';
import { WorkspaceChooser } from './WorkspaceChooser.js';

export interface PasskeySetupLandingProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onError'> {
	/** The link's token. @default read from the page's address */
	token?: string;
	headingSnippet?: ReactNode;
	/** Called once signed in. Without it, the page goes to `auth.afterSignIn`. */
	onSignIn?: () => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

type State =
	| { step: 'ready' }
	| { step: 'gone'; state: 'used' | 'expired' }
	| { step: 'working' }
	| { step: 'unsupported' }
	| { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
	| { step: 'second'; second: Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }> }
	| { step: 'failed'; message: string; kind: string | null; again: boolean };

export function PasskeySetupLanding({ token = undefined, headingSnippet, onSignIn, onError, messages, ...rest }: PasskeySetupLandingProps) {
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

	async function follow(step: SignInStep): Promise<void> {
		if (!step.done) {
			// A passkey sign-in never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
			if (step.next === 'verify_email') return;
			setView(step.next === 'workspace' ? { step: 'workspace', workspaces: step.workspaces, choose: step.choose } : { step: 'second', second: step });
			return;
		}
		if (onSignIn) onSignIn();
		else await goto(config?.afterSignIn ?? '/', { invalidateAll: true });
	}

	function fail(error: unknown) {
		const kind = isBridgeError(error) ? error.kind : null;
		const message = kind === 'wrong-device' ? t('magicLink.wrongDevice') : kind === 'cancelled' ? t('passkey.cancelled') : errorMessage(error, t, 'link.error.invalid');
		// A closed dialog leaves the link unused: the person may try again.
		setView({ step: 'failed', message, kind, again: kind === 'cancelled' });
		onError?.(error);
	}

	useMountOnce(async () => {
		found.current = token ?? takeEmailLink('passkey-setup');
		if (found.current === null) setView({ step: 'failed', message: t('verify.missingLink'), kind: null, again: false });
		else if (!(await getBridge().passkeys.supported())) setView({ step: 'unsupported' });
		else {
			// The page's one button is the only thing that uses the link: looking at it first spends nothing.
			const state = await previewLink(found.current);
			if (state !== 'open') setView({ step: 'gone', state });
		}
	});

	async function create() {
		if (found.current === null) return;
		setView({ step: 'working' });
		try {
			await follow(await getBridge().passkeys.setupLink.finish(found.current));
		} catch (error) {
			fail(error);
		}
	}

	async function choose(id: string) {
		const now = viewRef.current;
		if (now.step !== 'workspace') return;
		try {
			await follow(await now.choose(id));
		} catch (error) {
			fail(error);
		}
	}

	let body: ReactNode;
	if (view.step === 'gone') {
		body = <LinkGone heading={t('passkey.setupHeading')} headingSnippet={headingSnippet} state={view.state} href={`${authBase}/sign-in`} messages={messages} data-bridge-passkey-setup={view.state} {...rest} />;
	} else if (view.step === 'working') {
		body = (
			<AuthFormWrapper heading={null} data-bridge-passkey-setup="working" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
					<span>{t('magicLink.finishing')}</span>
				</div>
			</AuthFormWrapper>
		);
	} else if (view.step === 'second') {
		body = <SecondStepForm step={view.second} onStep={(next) => void follow(next)} className={rest.className} style={rest.style} messages={messages} />;
	} else if (view.step === 'workspace') {
		body = (
			<AuthFormWrapper heading={t('workspace.chooseHeading')} headingSnippet={headingSnippet} data-bridge-passkey-setup="workspace" {...rest}>
				<WorkspaceChooser workspaces={view.workspaces} onChoose={choose} messages={messages} />
			</AuthFormWrapper>
		);
	} else {
		body = (
			<AuthFormWrapper heading={t('passkey.setupHeading')} headingSnippet={headingSnippet} data-bridge-passkey-setup={view.step} data-error-kind={view.step === 'failed' ? (view.kind ?? undefined) : undefined} {...rest}>
				{view.step === 'unsupported' ? <Alert variant="error">{t('passkey.unsupported')}</Alert> : view.step === 'failed' ? <Alert variant="error">{view.message}</Alert> : <p>{t('passkey.setupPrompt')}</p>}
				{view.step === 'ready' || (view.step === 'failed' && view.again) ? (
					<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-passkey-create="" onClick={() => void create()}>
						{t('passkey.create')}
					</button>
				) : null}
				<div className="bridge-form-footer">
					<a href={`${authBase}/sign-in`} className="bridge-link">{t('action.backToSignIn')}</a>
				</div>
			</AuthFormWrapper>
		);
	}
	return (
		<>
			<NoReferrer />
			{body}
		</>
	);
}
