/**
 * Signs in from a sign-in link (a magic link), on the device that asked for it. Opened on another device it says so,
 * and the link still works on the right one. The link works once: opened again, it says the link is no longer valid.
 * A link sent to confirm it is you (`bridge.recheck.email`) signs nobody in: it renews the session the page that asked
 * is waiting in, and this page says to close the tab and go back.
 * With `storage: 'memory'` the verifier waited in localStorage, which every tab of the origin shares, so the tab the
 * link opens in signs in itself and holds the session in its own memory.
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
import { Spinner } from '../shared/Spinner.js';
import { takeEmailLink } from './email-link.js';
import { bounded, handOff, heldReturn, leave } from './finish-link.js';
import { LinkConfirm } from './LinkConfirm.js';
import { LinkGone } from './LinkGone.js';
import { PasskeyOffer } from './PasskeyOffer.js';
import { ReturnContinue } from './ReturnContinue.js';
import { SecondStepForm } from './SecondStepForm.js';
import { WorkspaceChooser } from './WorkspaceChooser.js';

export interface MagicLinkLandingProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onError'> {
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
	| { step: 'checking' }
	| { step: 'confirm'; token: string }
	| { step: 'gone'; state: 'used' | 'expired' }
	| { step: 'working' }
	| { step: 'signed-in'; to: string }
	| { step: 'rechecked' }
	| { step: 'return'; url: string }
	| { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
	| { step: 'second'; second: Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }> }
	| { step: 'failed'; message: string; kind: string | null }
	| { step: 'offer' };

export function MagicLinkLanding({ token = undefined, headingSnippet, onSignIn, onError, messages, ...rest }: MagicLinkLandingProps) {
	const t = useTranslator(messages);
	const config = useConfig();
	const authBase = config?.authBase ?? '/auth';

	const [view, setViewState] = useState<State>({ step: 'checking' });
	const viewRef = useRef<State>(view);
	const setView = (next: State) => {
		viewRef.current = next;
		setViewState(next);
	};

	/** Signed in by the link: a passkey is offered first when Bridge says so (TBP-536), then on. */
	async function finish() {
		setView({ step: 'offer' });
	}

	async function goOn() {
		if (onSignIn) {
			onSignIn();
			return;
		}
		// Signing in runs the route guard again, and that newer navigation can cancel this one: go again, then offer a link.
		const to = config?.afterSignIn ?? '/';
		const here = location.pathname;
		if (!(await leave(() => goto(to, { invalidateAll: true }), () => location.pathname !== here))) setView({ step: 'signed-in', to });
	}

	function fail(error: unknown) {
		const kind = isBridgeError(error) ? error.kind : null;
		setView({ step: 'failed', message: kind === 'wrong-device' ? t('magicLink.wrongDevice') : errorMessage(error, t, 'link.error.invalid'), kind });
		onError?.(error);
	}

	async function follow(step: SignInStep): Promise<void> {
		const held = heldReturn(step);
		if (held !== null) setView({ step: 'return', url: held });
		else if (step.done && step.rechecked === true) setView({ step: 'rechecked' });
		else if (handOff(step)) setView({ step: 'working' });
		else if (step.done) await finish();
		else if (step.next === 'workspace') setView({ step: 'workspace', workspaces: step.workspaces, choose: step.choose });
		// A link never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
		else if (step.next !== 'verify_email') setView({ step: 'second', second: step });
	}

	useMountOnce(() => {
		const found = token ?? takeEmailLink('magic-link');
		if (found === null) {
			setView({ step: 'failed', message: t('verify.missingLink'), kind: null });
			return;
		}
		// One button first: nothing is used up until it is pressed, so a mail scanner that opens the link spoils nothing.
		void previewLink(found).then((state) => {
			setView(state === 'open' ? { step: 'confirm', token: found } : { step: 'gone', state });
		});
	});

	function confirm() {
		const now = viewRef.current;
		if (now.step !== 'confirm') return;
		const found = now.token;
		setView({ step: 'working' });
		bounded(getBridge().magicLink.finish(found)).then(follow).catch(fail);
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

	if (view.step === 'offer') return <PasskeyOffer onDone={() => void goOn()} messages={messages} className={rest.className} style={rest.style} />;
	if (view.step === 'checking') {
		return (
			<AuthFormWrapper heading={null} data-bridge-magic-link="checking" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
					<span>{t('link.checking')}</span>
				</div>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'confirm') return <LinkConfirm heading={t('login.heading')} headingSnippet={headingSnippet} label={t('login.submit')} onconfirm={confirm} messages={messages} data-bridge-magic-link="confirm" {...rest} />;
	if (view.step === 'gone') return <LinkGone heading={t('login.heading')} headingSnippet={headingSnippet} state={view.state} href={`${authBase}/sign-in`} messages={messages} data-bridge-magic-link={view.state} {...rest} />;
	if (view.step === 'working') {
		return (
			<AuthFormWrapper heading={null} data-bridge-magic-link="working" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
					<span>{t('magicLink.finishing')}</span>
				</div>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'return') return <ReturnContinue url={view.url} headingSnippet={headingSnippet} messages={messages} {...rest} />;
	if (view.step === 'rechecked') {
		return (
			<AuthFormWrapper heading={t('recheck.heading')} headingSnippet={headingSnippet} data-bridge-magic-link="rechecked" {...rest}>
				<Alert variant="success">{t('recheck.confirmed')}</Alert>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'signed-in') {
		return (
			<AuthFormWrapper heading={t('login.heading')} headingSnippet={headingSnippet} data-bridge-magic-link="signed-in" {...rest}>
				<div className="bridge-form-footer">
					<a href={view.to} className="bridge-link">{t('invite.continue')}</a>
				</div>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'second') return <SecondStepForm step={view.second} onStep={(next) => void follow(next)} className={rest.className} style={rest.style} messages={messages} />;
	if (view.step === 'workspace') {
		return (
			<AuthFormWrapper heading={t('workspace.chooseHeading')} headingSnippet={headingSnippet} data-bridge-magic-link="workspace" {...rest}>
				<WorkspaceChooser workspaces={view.workspaces} onChoose={choose} messages={messages} />
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper heading={t('login.heading')} headingSnippet={headingSnippet} data-bridge-magic-link="failed" data-error-kind={view.kind ?? undefined} {...rest}>
			<Alert variant="error">{view.message}</Alert>
			<div className="bridge-form-footer">
				<a href={`${authBase}/sign-in`} className="bridge-link">{t('action.backToSignIn')}</a>
			</div>
		</AuthFormWrapper>
	);
}
