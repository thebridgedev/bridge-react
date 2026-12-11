/**
 * Finishes a sign-up from its email link, in the browser that started it, and signs the person in right here, in the
 * tab the link opened, whichever storage the app uses. The tab that started the sign-up is told it finished
 * (link-relay), and goes on signed in too, or says where the person is. Opened in another browser or on another device it
 * says so, offers to sign up again here, and the link still works in the right browser.
 *
 * Every wait has a bound: finishing fails with an error after a while, and once signed in the page goes on, or offers a
 * link when it cannot.
 *
 * Signing up again with an address that already has an account, at the app's limit of workspaces one person can create,
 * signs the person in: the page says "You already have an account, so we signed you in", then the usual workspace pick.
 */
import { useConfig } from '../../react/hooks.js';
import { isBridgeError, type SignInOptions, type SignInStep, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { previewLink } from '../../core/link-preview.js';
import { announceSignUpFinished } from '../../core/link-relay.js';
import { passwordHintOf } from '../../core/password-hint.js';
import { goto } from '../../core/router.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { PasswordHint } from '../shared/PasswordHint.js';
import { PasswordInput } from '../shared/PasswordInput.js';
import { PasswordStrength } from '../shared/PasswordStrength.js';
import { Spinner } from '../shared/Spinner.js';
import { takeEmailLink } from './email-link.js';
import { bounded, handOff, heldReturn, leave } from './finish-link.js';
import { LinkConfirm } from './LinkConfirm.js';
import { LinkGone } from './LinkGone.js';
import { ReturnContinue } from './ReturnContinue.js';
import { SecondStepForm } from './SecondStepForm.js';
import { WorkspaceChooser } from './WorkspaceChooser.js';

export interface VerifyEmailProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onError'> {
	/** The link's token. @default read from the page's address */
	token?: string;
	headingSnippet?: ReactNode;
	/** Called once signed in. Without it, the page goes to `auth.afterSignIn`. */
	onSignIn?: () => void;
	onError?: (error: unknown) => void;
	/**
	 * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
	 * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place
	 * the PasswordStrength component yourself.
	 */
	passwordStrength?: boolean;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

type State =
	| { step: 'checking' }
	| { step: 'confirm'; token: string }
	| { step: 'gone'; state: 'used' | 'expired' }
	| { step: 'working' }
	| { step: 'return'; url: string }
	| { step: 'signed-in'; to: string }
	| { step: 'workspace'; workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> }
	| { step: 'second'; second: Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }> }
	| { step: 'failed'; message: string; kind: string | null }
	| { step: 'already'; then: () => void }
	| { step: 'password'; token: string; error: string | null; sending: boolean; leaked?: string };

export function VerifyEmail({ token = undefined, headingSnippet, onSignIn, onError, passwordStrength = true, messages, ...rest }: VerifyEmailProps) {
	const t = useTranslator(messages);
	const config = useConfig();
	const authBase = config?.authBase ?? '/auth';

	const [view, setViewState] = useState<State>({ step: 'checking' });
	const viewRef = useRef<State>(view);
	const setView = (next: State) => {
		viewRef.current = next;
		setViewState(next);
	};
	/** A repeat sign-up at the workspace limit signed the person in (no workspace was made). */
	const [already, setAlreadyState] = useState(false);
	const alreadyRef = useRef(false);
	const setAlready = (next: boolean) => {
		alreadyRef.current = next;
		setAlreadyState(next);
	};
	const [rules, setRules] = useState<SignInOptions['password']>(undefined);
	// The app's minimum length, for the field's hint: the same number as the checklist under it.
	const minLength = rules?.minLength ?? 8;

	async function finish() {
		if (onSignIn) {
			onSignIn();
			return;
		}
		// Signing in runs the route guard again, and that newer navigation can cancel this one: go again, then offer a link.
		const to = config?.afterSignIn ?? '/';
		const here = location.pathname;
		if (!(await leave(() => goto(to, { invalidateAll: true }), () => location.pathname !== here))) setView({ step: 'signed-in', to });
	}

	/** auth-core's finish, with the password chosen at the link (from the release that takes it). */
	const finishSignUp = (link: string, password?: string, acceptLeaked = false): Promise<SignInStep> =>
		(getBridge().signUp.finish as (token: string, password?: string, options?: { acceptLeaked?: boolean }) => Promise<SignInStep>)(link, password, acceptLeaked ? { acceptLeaked: true } : {});

	/** A sign-up started with no password: the person chooses it here, and the link is finished with it. */
	const [chosen, setChosenState] = useState('');
	const chosenRef = useRef('');
	const setChosen = (next: string) => {
		chosenRef.current = next;
		setChosenState(next);
	};

	// TBP-1085, TBP-1045: the password's own message under it, never the browser's bubble or a greyed-out button.
	const checks = useFieldChecks();
	const chosenProblem = checks.of('password', chosen);

	async function choosePassword(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const now = viewRef.current;
		if (now.step !== 'password' || now.sending) return;
		const form = event.currentTarget;
		const typed = fieldValue(form, 'password') ?? chosenRef.current;
		setChosen(typed);
		const hint = passwordHintOf(rules, typed);
		if (!checks.check(form, { password: !typed ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined }, { password: typed })) return;
		await sendPassword(false);
	}

	async function sendPassword(acceptLeaked: boolean) {
		const now = viewRef.current;
		if (now.step !== 'password' || now.sending) return;
		const link = now.token;
		const password = chosenRef.current;
		setView({ ...now, sending: true, error: null });
		try {
			await follow(await bounded(finishSignUp(link, password, acceptLeaked)));
		} catch (error) {
			if (isBridgeError(error) && (error.code === 'password_rules' || error.code === 'password_required')) {
				setView({ step: 'password', token: link, sending: false, error: errorMessage(error, t, 'password.tooShort') });
				return;
			}
			// A password from a public leak: choose another, or on Warn use it anyway.
			if (isBridgeError(error, 'password-leaked')) {
				setView({ step: 'password', token: link, sending: false, error: errorMessage(error, t), ...(error.leakedPasswords === 'warn' && !acceptLeaked ? { leaked: password } : {}) });
				return;
			}
			fail(error);
		}
	}

	function fail(error: unknown) {
		setView({ step: 'failed', message: errorMessage(error, t, 'link.error.invalid'), kind: isBridgeError(error) ? error.kind : null });
		onError?.(error);
	}

	/** The sign-up is finished and signed in: the tab that started it stops waiting (link-relay). */
	function announce() {
		if (config?.issuer !== undefined) announceSignUpFinished(config.issuer);
	}

	async function follow(step: SignInStep): Promise<void> {
		if (step.done) announce();
		if (!step.done && step.next === 'workspace' && step.alreadyHadAccount === true) setAlready(true);
		// Signed in instead of a new workspace: say so before going on.
		if (step.done && step.alreadyHadAccount === true && !alreadyRef.current) {
			setAlready(true);
			setView({ step: 'already', then: () => void follow(step) });
			return;
		}
		const held = heldReturn(step);
		if (held !== null) setView({ step: 'return', url: held });
		else if (handOff(step)) setView({ step: 'working' });
		else if (step.done) await finish();
		else if (step.next === 'workspace') setView({ step: 'workspace', workspaces: step.workspaces, choose: step.choose });
		// A link never answers verify_email (only a social sign-up with an unconfirmed address does, on the sign-in form).
		else if (step.next !== 'verify_email') setView({ step: 'second', second: step });
	}

	useMountOnce(() => {
		getBridge()
			.signIn.options()
			.then((found) => setRules(found.password))
			.catch(() => undefined);
		// The token given, or the page's own address.
		const found = token ?? takeEmailLink('verify-email');
		if (found === null) {
			setView({ step: 'failed', message: t('verify.missingLink'), kind: null });
			return;
		}
		// One button first: nothing is used up until it is pressed, so a mail scanner spoils nothing.
		void previewLink(found).then((state) => {
			setView(state === 'open' ? { step: 'confirm', token: found } : { step: 'gone', state });
		});
	});

	function confirm() {
		const now = viewRef.current;
		if (now.step !== 'confirm') return;
		const found = now.token;
		setView({ step: 'working' });
		void start(found);
	}

	async function start(found: string) {
		try {
			// Finished here, in the tab the link opened, and signed in here (owner, 24 Nov): no hand-off to the first tab.
			await follow(await bounded(finishSignUp(found)));
		} catch (error) {
			// Started with no password: the person chooses it now; the link stays usable.
			if (isBridgeError(error) && error.code === 'password_required') {
				setView({ step: 'password', token: found, error: null, sending: false });
				return;
			}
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

	if (view.step === 'checking') {
		return (
			<AuthFormWrapper heading={null} data-bridge-verify-email="checking" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
					<span>{t('link.checking')}</span>
				</div>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'confirm') {
		return <LinkConfirm heading={t('link.verifyEmail.heading')} headingSnippet={headingSnippet} label={t('link.button.verifyEmail')} description={t('link.verifyEmail.description')} onconfirm={confirm} messages={messages} data-bridge-verify-email="confirm" {...rest} />;
	}
	if (view.step === 'gone') {
		return <LinkGone heading={t('signup.heading')} headingSnippet={headingSnippet} state={view.state} href={`${authBase}/sign-up`} messages={messages} data-bridge-verify-email={view.state} {...rest} />;
	}
	if (view.step === 'working') {
		return (
			<AuthFormWrapper heading={null} data-bridge-verify-email="working" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
					<span>{t('verify.finishing')}</span>
				</div>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'return') return <ReturnContinue url={view.url} headingSnippet={headingSnippet} messages={messages} {...rest} />;
	if (view.step === 'signed-in') {
		return (
			<AuthFormWrapper heading={t('signup.heading')} headingSnippet={headingSnippet} data-bridge-verify-email="signed-in" {...rest}>
				<div className="bridge-form-footer">
					<a href={view.to} className="bridge-link">{t('invite.continue')}</a>
				</div>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'already') {
		const then = view.then;
		return (
			<AuthFormWrapper heading={t('signup.heading')} headingSnippet={headingSnippet} data-bridge-verify-email="already" {...rest}>
				<Alert variant="info" data-bridge-already-had-account="">{t('signup.alreadyHadAccount')}</Alert>
				<button type="button" className="bridge-btn bridge-btn-primary" onClick={() => then()}>{t('invite.continue')}</button>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'password') {
		return (
			<AuthFormWrapper heading={t('forgot.headingSet')} headingSnippet={headingSnippet} data-bridge-verify-email="password" {...rest}>
				{view.error ? <Alert variant="error">{view.error}</Alert> : null}
				<form noValidate onSubmit={(event) => void choosePassword(event)}>
					<div className="bridge-form-group">
						<label htmlFor="verify-password">{t('field.newPassword')}</label>
						<PasswordInput
							id="verify-password"
							name="password"
							aria-describedby="verify-password-rules"
							aria-invalid={chosenProblem ? 'true' : undefined}
							autoComplete="new-password"
							placeholder={t('rules.minLength', { count: minLength })}
							value={chosen}
							onChange={(event) => setChosen(event.currentTarget.value)}
							showLabel={t('action.showPassword')}
							hideLabel={t('action.hidePassword')}
							disabled={view.sending}
							required
						/>
						<PasswordHint id="verify-password-rules" rules={rules} password={chosen} problem={chosenProblem} t={t} />
						{passwordStrength && rules?.strengthMeter !== false ? <PasswordStrength password={chosen} rules={rules} t={t} /> : null}
						{view.leaked !== undefined && view.leaked === chosen ? (
							<button type="button" className="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway="" onClick={() => void sendPassword(true)} disabled={view.sending}>
								{t('password.leaked.useAnyway')}
							</button>
						) : null}
					</div>
					<button type="submit" className="bridge-btn-primary" disabled={view.sending}>
						{view.sending ? <Spinner size={16} /> : null}
						{t('forgot.setSubmit')}
					</button>
				</form>
			</AuthFormWrapper>
		);
	}
	if (view.step === 'second') return <SecondStepForm step={view.second} onStep={(next) => void follow(next)} className={rest.className} style={rest.style} messages={messages} />;
	if (view.step === 'workspace') {
		return (
			<AuthFormWrapper heading={t('workspace.chooseHeading')} headingSnippet={headingSnippet} data-bridge-verify-email="workspace" {...rest}>
				{already ? <Alert variant="info" data-bridge-already-had-account="">{t('signup.alreadyHadAccount')}</Alert> : null}
				<WorkspaceChooser workspaces={view.workspaces} onChoose={choose} messages={messages} />
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper heading={t('signup.heading')} headingSnippet={headingSnippet} data-bridge-verify-email="failed" data-error-kind={view.kind ?? undefined} {...rest}>
			<Alert variant="error">{view.message}</Alert>
			{view.kind === 'wrong-device' ? (
				// Another browser or device: signing up again here is the way on (the link still works where it started).
				<div className="bridge-form-footer">
					<a href={`${authBase}/sign-up`} className="bridge-link" data-bridge-verify-sign-up-again="">{t('login.signupLink')}</a>
				</div>
			) : null}
			<div className="bridge-form-footer">
				<a href={`${authBase}/sign-in`} className="bridge-link">{t('action.backToSignIn')}</a>
			</div>
		</AuthFormWrapper>
	);
}
