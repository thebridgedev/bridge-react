/**
 * Sign in with email and password, or with a sign-in link sent by email (a magic link), then pick a workspace when the
 * person has several. On success it calls `onSignIn`, or goes to the page the person was sent here from (else
 * `auth.afterSignIn`).
 *
 * The form shows the methods the app's sign-in options list: the password fields when it offers passwords, "Email me a
 * sign-in link" when it offers links, and "Sign in with a passkey" when it offers passkeys and the browser can use them.
 * With passkeys, the email field also offers the person's passkeys in its autofill list, where the browser supports it;
 * the button stays for a phone or a security key. The social providers the app offers show as "Continue with …"
 * buttons; the provider's answer comes back to this page and is finished here. On an app set to codes, "Email me a code"
 * takes the place of the link: a code screen with the address partly hidden, a new code after 60 seconds and "Wrong
 * email?". A sign-in that needs a second step asks for it (an authenticator app, an email code, a text, a recovery code,
 * or a way to set up first). An expired password says a link to choose a new one is on its way. Other methods (company
 * login) arrive as new sign-in steps and join the same way.
 *
 * Login security: a suspended person is told so, with the app's support contact; a password found in a public data leak
 * is flagged after signing in (on Warn, with "Not now"), or must be replaced before signing in (on Refuse), through the
 * emailed link to set a new one.
 */
import {
	emailConfirmationOf,
	hostedPageRedirect,
	isBridgeError,
	isPasswordChangeRequired,
	isPasswordExpired,
	passkeyHandOver,
	readCompanyReturn,
	readReturnTo,
	readSocialReturn,
	takeCompanyReturn,
	takeSocialReturn,
	type CompanyLinkRequired,
	type EmailCodeStep,
	type SignInOptions,
	type SignInStep,
	type SignUpCodeStep,
	type SocialProvider,
	type WorkspaceChoice,
} from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { carryEmail } from '../../core/carry.js';
import { getBridge, peekConfig, takeEndedReason } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue, looksLikeEmail, showPressed } from '../../core/form-check.js';
import { holdSignInPage } from '../../core/guard.js';
import { errorMessage } from '../../core/i18n.js';
import { supportLink } from '../../core/login-security.js';
import { showNotice } from '../../core/notice.js';
import { chooseEmail, emailChosen, firstView, isCodePage, isTvLike, phoneSignInOf } from '../../core/phone-sign-in.js';
import { providerName } from '../../core/profile.js';
import { currentUrl, goto } from '../../core/router.js';
import { holdSignInPage as holdForLeak } from '../../core/sign-in-hold.js';
import { takeSocialProvider } from '../../core/social-provider.js';
import { get } from '../../core/store.js';
import { session } from '../../core/stores.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { usePageUrl } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { FieldError } from '../shared/FieldError.js';
import { PasswordInput } from '../shared/PasswordInput.js';
import { Spinner } from '../shared/Spinner.js';
import { TermsNotice } from '../shared/TermsNotice.js';
import { CheckYourEmail } from './CheckYourEmail.js';
import { DeviceSignIn } from './DeviceSignIn.js';
import { EmailCodeScreen } from './EmailCodeScreen.js';
import { continueOnAppPage, handOff, heldReturn } from './finish-link.js';
import { LeakedPasswordStep } from './LeakedPasswordStep.js';
import { PasskeyIcon } from './PasskeyIcon.js';
import { PasskeyOffer } from './PasskeyOffer.js';
import { ProviderButtons } from './ProviderButtons.js';
import { ReturnContinue } from './ReturnContinue.js';
import { SecondStepForm } from './SecondStepForm.js';
import { SocialButtons } from './SocialButtons.js';
import { useLive } from './use-live.js';
import { WorkspaceChooser } from './WorkspaceChooser.js';

/** The sign-in form that owns the page's one passkey autofill wait (TBP-1103). */
let autofillOwner: object | null = null;

export interface SignInFormProps extends HTMLAttributes<HTMLDivElement> {
	/** Heading on the credentials step. @default the shared "Log in to your account" copy; `null` for none */
	heading?: string | null;
	/** Replaces the heading on the credentials step only. */
	headingSnippet?: ReactNode;
	/** Show the app's logo (from its App Properties in the dashboard) above the form. @default true; `false` when your page draws it itself */
	showLogo?: boolean;
	/** Show the sign-up link. @default whether the app's sign-in options allow sign-up */
	showSignupLink?: boolean;
	signupHref?: string;
	showForgotPassword?: boolean;
	forgotPasswordHref?: string;
	/** Sign straight in to this workspace. */
	workspace?: string;
	/** Called once signed in. Without it, the form goes to the return address. */
	onSignIn?: () => void;
	onError?: (error: unknown) => void;
	/** Replaces the sign-up line under the form. */
	footer?: ReactNode;
	messages?: BridgeMessages;
	/**
	 * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no
	 * options, no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in
	 * page; put it where nobody can use it (`inert`). @default none: the form asks Bridge for the app's options
	 */
	preview?: SignInOptions;
}

type Second = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;
type Choice = { workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> };

const PROVIDERS: readonly SocialProvider[] = ['google', 'linkedin', 'facebook', 'github', 'azure', 'apple'];

export function SignInForm({
	heading = undefined,
	headingSnippet,
	showLogo = true,
	showSignupLink = undefined,
	signupHref = undefined,
	showForgotPassword = true,
	forgotPasswordHref = undefined,
	workspace = undefined,
	onSignIn,
	onError,
	footer,
	messages,
	preview = undefined,
	className,
	style,
	...rest
}: SignInFormProps) {
	const t = useTranslator(messages);
	const config = peekConfig();
	const authBase = config?.authBase ?? '/auth';
	const pageUrl = usePageUrl();

	const [email, setEmail, emailRef] = useLive('');
	const [password, setPassword, passwordRef] = useLive('');
	const [loading, setLoading, loadingRef] = useLive(false);
	const [failure, setFailure] = useState<string | null>(null);
	/** The kind of the last refusal: a suspended person also sees the app's support contact. */
	const [failureKind, setFailureKind] = useState<string | null>(null);
	/** The password used is in a public data leak: on Warn signed in, then `then` goes on; on Refuse not signed in. */
	const [leaked, setLeaked, leakedRef] = useLive<{ mode: 'warn' | 'refuse'; then: (() => void) | null } | null>(null);
	// Signed in on Warn with a leaked password: the page is held, so the app's own route guard does not move on first (TBP-85).
	const releaseHold = useRef<(() => void) | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [linkSent, setLinkSent] = useState(false);
	const [options, setOptions, optionsRef] = useLive<SignInOptions | null>(null);
	/** Until the app's options are read (or could not be): the form is not drawn with guessed ways to sign in, which would
	 *  show a password field or leave out the providers for a moment (TBP-1083). A preview has its options from the start. */
	const [optionsPending, setOptionsPending] = useState(preview === undefined);
	/** The app's people sign in with a username: the password form asks for it instead of the email. */
	const byUsername = options?.signInWith === 'username';
	const byUsernameRef = useRef(byUsername);
	byUsernameRef.current = byUsername;
	const [choice, setChoice, choiceRef] = useLive<Choice | null>(null);
	const [settled, setSettled, settledRef] = useLive(false);
	/**
	 * Back from a social provider or a company's login (TBP-1060): one calm "Signing you in" from the first render until
	 * the answer is finished, never the form. A refusal brings the form back with its message.
	 */
	const [returning, setReturning] = useState(() => typeof window !== 'undefined' && (readSocialReturn(window.location.hash) !== null || readCompanyReturn(window.location.hash) !== null));
	/** A finished sign-in whose return to the person's own machine waits for a click (a Continue button). */
	const [heldBack, setHeldBack] = useState<string | null>(null);
	/** The right password that no longer meets the app's rules: a link to choose a new one was emailed. */
	const [mustChoose, setMustChoose] = useState<'asked' | 'expired' | 'resent' | null>(null);
	/** On an app set to codes: the code emailed to sign in with, waiting to be typed. */
	const [codeStep, setCodeStep, codeStepRef] = useLive<EmailCodeStep<SignInStep> | null>(null);
	/**
	 * Back from a provider that did not confirm the address, on an app set to codes (TBP-1064): the code Bridge emailed,
	 * typed here. Then the sign-up goes on as every provider's does (TBP-1068): the passkey offer when the app makes one, a
	 * workspace, the app.
	 */
	const [providerCode, setProviderCode, providerCodeRef] = useLive<{ step: SignUpCodeStep; provider: string | null } | null>(null);
	/** The second step, while it waits for its code or a number. */
	const [second, setSecond, secondRef] = useLive<Second | null>(null);
	/** A social sign-up whose address the provider did not confirm: the address Bridge emailed its own link to. */
	const [checkEmail, setCheckEmail] = useState<string | null>(null);
	/** Why the address is checked: the provider did not confirm it (TBP-1064). */
	const [checkReason, setCheckReason] = useState<string | null>(null);
	const social = options?.social ?? [];
	const support = failureKind === 'suspended' ? supportLink(options?.supportContact) : null;
	/** A social sign-in found no account for the address: the provider, for a one-click "Create an account with …". */
	const [noAccountWith, setNoAccountWith] = useState<SocialProvider | null>(null);
	/** A provider the person tried first was linked as this sign-in finished: shown once, before going on. */
	const [linkedName, setLinkedName] = useState<string | null>(null);
	/** "Sign in with SSO": shown when the app has a company login on; asks only for the work email. */
	const companyOffered = options?.companyLogin === true;
	const [ssoMode, setSsoMode] = useState(false);
	/** The finished step the "now connected" notice waits on: its Continue goes on with it (to the app, on the hosted page). */
	const afterLinked = useRef<SignInStep | null>(null);
	const [passkeySupported, setPasskeySupported, passkeySupportedRef] = useLive(false);
	/** Signed in: a passkey is offered before going on, when Bridge says so (TBP-536). */
	const [offering, setOffering, offeringRef] = useLive(false);

	// While a sign-in is under way here, or its "now connected" notice shows, the person is signed in already: the page
	// stays until the form itself goes on (the guard would otherwise leave it for the app before the notice is read).
	// Held while signing in, while a provider now connected is said, and while a passkey is offered (TBP-536).
	useEffect(() => holdSignInPage(loading || linkedName !== null || offering), [loading, linkedName, offering]);

	const signUpShown = showSignupLink ?? options?.signUp ?? true;
	const passwordOffered = options === null || options.methods.includes('password');
	const linkOffered = options !== null && options.methods.includes('magicLink');
	/** The app proves addresses with a code, not a link: "Email me a code". */
	const codeOffered = linkOffered && emailConfirmationOf(options) === 'code';
	const codeOfferedRef = useRef(codeOffered);
	codeOfferedRef.current = codeOffered;
	const passkeysOffered = passkeySupported && options !== null && options.methods.includes('passkeys');
	const emailAutocomplete = passkeysOffered ? 'username webauthn' : 'username';
	const autofillStarted = useRef(false);
	const destroyed = useRef(false);
	/** This form, as the owner of the page's one autofill wait (TBP-1103). */
	const autofillMark = useRef({}).current;
	const mountedOnce = useRef(false);

	/**
	 * Waits for the person to pick a passkey from the email field's autofill list. A closed list is not an error. One
	 * wait per page (TBP-1103): a form gone before its options arrived starts none, the newest form owns the wait (the
	 * browser ends an older one itself), and a form that goes away ends only a wait it owns.
	 */
	async function startAutofill() {
		const bridge = getBridge();
		if (autofillStarted.current || destroyed.current) return;
		autofillStarted.current = true;
		if (!(await bridge.passkeys.autofillSupported()) || destroyed.current) return;
		autofillOwner = autofillMark;
		try {
			await follow(await bridge.passkeys.signIn({ autofill: true, ...(workspace ? { workspace } : {}) }));
		} catch (error) {
			// Bridge's own page cannot offer a passkey (it belongs to the app's page): waiting for the list ends quietly.
			// A browser that refuses the app's passkey domain on this page (related origins it does not support) waits quietly too.
			if (!isBridgeError(error, 'cancelled') && !isBridgeError(error, 'origin-not-allowed') && passkeyHandOver(error) === null) fail(error);
		}
	}

	function mountWork() {
		// A preview (TBP-1083): the given options, the passkey button where they offer passkeys, and nothing asked or started.
		if (preview !== undefined) {
			setOptions(preview);
			setPasskeySupported(preview.methods.includes('passkeys'));
			return;
		}
		// Why the last session ended: told by the client as it happened, or read from the session on a fresh page.
		const now = get(session);
		const ended = takeEndedReason() ?? (now.status === 'signed-out' ? now.reason : null);
		if (ended === 'session-ended') setNotice(t('session.ended'));
		if (ended === 'access-removed') setNotice(t('session.accessRemoved'));
		// The workspace asks for a second step now (TBP-1078): said so, and the sign-in asks for it, or to set one up.
		if (ended === 'second-step-required') setNotice(t('session.secondStepRequired'));
		const bridge = getBridge();
		// Back from the company's login, or sent by its portal to start one: finished, or started, here.
		const company = takeCompanyReturn();
		if (company !== null) {
			setLoading(true);
			('start' in company
				? bridge.companyLogin.start({ connection: company.start }).then((url) => {
						setSettled(true);
						location.assign(url);
					})
				: bridge.companyLogin.finish(company).then((step) => {
						if (!step.done) setReturning(false);
						return step.done === false && step.next === 'link_required' ? linkFirst(step) : follow(step);
					})
			)
				.catch((error: unknown) => {
					setReturning(false);
					fail(error);
				})
				.finally(() => setLoading(false));
		}
		// Back from a social provider: its answer finishes here, in the browser that started.
		const answer = takeSocialReturn();
		if (answer !== null) {
			setLoading(true);
			const provider = takeSocialProvider();
			bridge.social
				.finish(answer)
				.then((step) => {
					if (step.done === false && step.next === 'verify_code') {
						setReturning(false);
						setProviderCode({ step, provider });
						return;
					}
					// A step to take here (a workspace, a second step, an email check): the calm state gives way to it.
					if (!step.done) setReturning(false);
					if (step.done === false && step.next === 'verify_email' && provider !== null) setCheckReason(t('code.providerCheck', { provider: providerName(provider) }));
					return follow(step);
				})
				.catch((error: unknown) => {
					setReturning(false);
					if (isBridgeError(error, 'cancelled')) setNotice(t('passkey.cancelled'));
					// No account for the address: one click makes one with the same provider, when the app takes sign-ups.
					else if (isBridgeError(error) && error.code === 'no_account' && PROVIDERS.includes(error.reason as SocialProvider)) {
						setNoAccountWith(error.reason as SocialProvider);
						setNotice(t('social.noAccount'));
					} else fail(error);
				})
				.finally(() => setLoading(false));
		}
		bridge.signIn
			.options()
			.then(async (found) => {
				setOptions(found);
				// Bridge's own page, opened for an app whose users sign in in the app, with no sign-in request: on to the app's
				// sign-in page. A request (an app, a program, an assistant) is always signed in here.
				// Back from a company's login or a social provider, the request this page signs in for is held at Bridge with the
				// answer (the page no longer holds it): the finish goes on here, never sent to the app's own sign-in page meanwhile.
				if (config?.signInRequests && company === null && answer === null) {
					const away = hostedPageRedirect(found, location.href, (await bridge.request.current()) !== null);
					if (away !== null) {
						setSettled(true);
						location.replace(away);
						return;
					}
				}
				if (!found.methods.includes('passkeys')) return;
				const supported = await bridge.passkeys.supported();
				setPasskeySupported(supported);
				if (supported) void startAutofill();
			})
			.catch(() => undefined)
			.finally(() => setOptionsPending(false));
	}

	useEffect(() => {
		destroyed.current = false;
		if (!mountedOnce.current) {
			mountedOnce.current = true;
			mountWork();
		} else if (passkeySupportedRef.current && preview === undefined) {
			// Strict mode mounted the form again: the autofill wait its first clean-up ended starts again.
			autofillStarted.current = false;
			void startAutofill();
		}
		return () => {
			releaseHold.current?.();
			releaseHold.current = null;
			holdSignInPage(false);
			destroyed.current = true;
			// An autofill wait must not outlive the form; a wait another form owns now is left alone (TBP-1103).
			if (autofillOwner === autofillMark) {
				autofillOwner = null;
				void getBridge().passkeys.cancel();
			}
		};
		// Once per mount, as bridge-svelte's onMount and onDestroy.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	/** Signs in with a passkey from the browser's dialog: a phone, a security key, or this device. */
	async function signInWithPasskey() {
		if (loadingRef.current) return;
		setFailure(null);
		setNotice(null);
		setLoading(true);
		try {
			const typed = emailRef.current.trim();
			await follow(await getBridge().passkeys.signIn({ ...(typed ? { email: typed } : {}), ...(workspace ? { workspace } : {}) }));
		} catch (error) {
			const found = optionsRef.current;
			if (isBridgeError(error, 'cancelled')) setNotice(t('passkey.cancelled'));
			// On Bridge's own page a passkey belongs to the app's sign-in page: the person is taken there.
			else if (continueOnAppPage(error)) setNotice(t('passkey.handover'));
			// Bridge's page with related origins (TBP-873) in a browser that does not support them (Firefox): the browser
			// refuses the app's passkey domain here, and the person goes on to the app's own sign-in page, as without them.
			else if (isBridgeError(error, 'origin-not-allowed') && config?.signInRequests && found?.signIn?.url && /^https:\/\//.test(found.signIn.url)) {
				setNotice(t('passkey.handover'));
				location.assign(found.signIn.url);
			} else fail(error);
		} finally {
			setLoading(false);
		}
	}

	/**
	 * Signed in. Where the app offers passkeys, Bridge is asked first whether to offer one (TBP-536); then on. Asked here,
	 * while the step the person is on still shows, so nothing comes in between when there is nothing to offer (TBP-1060).
	 */
	async function finish() {
		if (!offeringRef.current && optionsRef.current?.passkeyOffer !== undefined && passkeySupportedRef.current) {
			const offer = await getBridge()
				.passkeys.offer()
				.catch(() => null);
			if (offer !== null && (offer.offer || offer.automatic)) {
				setOffering(true);
				return;
			}
		}
		await goOn();
	}

	/** The way into the app once signed in: until it has opened, a workspace list keeps its chosen row busy (TBP-1060). */
	const leaving = useRef<Promise<void> | null>(null);

	function goOn(): Promise<void> {
		setOffering(false);
		setSettled(true);
		if (onSignIn) {
			onSignIn();
			return Promise.resolve();
		}
		const back = readReturnTo(currentUrl().href, config?.returnToParam);
		// Settled either way: a navigation the guard starts meanwhile (signed in on the sign-in page) may replace this one.
		leaving.current = goto(back ?? config?.afterSignIn ?? '/', { invalidateAll: true }).catch(() => undefined);
		return leaving.current;
	}

	function fail(error: unknown) {
		setFailureKind(isBridgeError(error) ? error.kind : null);
		onError?.(error);
		// The password was right but is in a public leak, on Refuse: no session; a new password is the way on.
		if (isBridgeError(error, 'password-change-required') && emailRef.current.trim() !== '') {
			setFailure(null);
			setLeaked({ mode: 'refuse', then: null });
			return;
		}
		setFailure(errorMessage(error, t, 'login.error.invalidCredentials'));
	}

	/** Sends the browser to the company's login: by the work email typed, or for a workspace that requires it. */
	async function startCompany(input: { email: string } | { workspace: string }) {
		if (loadingRef.current) return;
		setFailure(null);
		setNotice(null);
		setLoading(true);
		try {
			const url = await getBridge().companyLogin.start(input);
			setSettled(true);
			location.assign(url);
		} catch (error) {
			if (isBridgeError(error) && error.code === 'no_company_login') setFailure(t('company.none'));
			else fail(error);
		} finally {
			setLoading(false);
		}
	}

	/** An account already holds the address: sign in the usual way once, and the company's login is linked then. */
	function linkFirst(step: CompanyLinkRequired) {
		setSecond(null);
		setChoice(null);
		setSsoMode(false);
		setEmail(step.email);
		setNotice(t('company.linkFirst', { company: step.name }));
	}

	async function follow(step: SignInStep) {
		// Signed in with a password from a public leak, on Warn: offer to change it before going on.
		if (step.done && step.passwordLeaked === true && leakedRef.current === null) {
			releaseHold.current?.();
			releaseHold.current = holdForLeak();
			setSecond(null);
			setChoice(null);
			setLeaked({ mode: 'warn', then: () => void followAfterLeak(step) });
			return;
		}
		await followAfterLeak(step);
	}

	async function followAfterLeak(step: SignInStep) {
		setLeaked(null);
		releaseHold.current?.();
		releaseHold.current = null;
		// A provider the person tried first is now linked to this account: said once, before anything else.
		if (step.done && step.linked !== undefined && afterLinked.current === null) {
			// Said once as a notice where the person goes on to, not a page with Continue (TBP-1055). The hosted page's
			// hand-off to another app keeps the page: the notice would not reach the app there.
			afterLinked.current = step;
			if (step.handoff !== undefined) {
				setLinkedName(step.linked.name);
				return;
			}
			showNotice(t('social.linked', { provider: step.linked.name }));
		}
		const held = heldReturn(step);
		if (held !== null) {
			setHeldBack(held);
			setSettled(true);
		} else if (handOff(step)) {
			setSettled(true);
		} else if (step.done) {
			await finish();
		} else if (step.next === 'verify_email') {
			setSecond(null);
			setChoice(null);
			setCheckEmail(step.email);
		} else if (step.next === 'workspace') {
			setSecond(null);
			setChoice({ workspaces: step.workspaces, choose: step.choose });
		} else {
			setChoice(null);
			setSecond(step as Second);
		}
	}

	/**
	 * What blocks the form, under each field (TBP-1085, TBP-1103): our own messages, never the browser's bubble. A message
	 * shows while the field still holds what was checked; typing in the field clears it.
	 */
	const checks = useFieldChecks();
	/** The email and password form, whose email field the "Email me a code / link" row under it checks. */
	const passwordForm = useRef<HTMLFormElement>(null);
	const emailProblem = checks.of('email', email);
	const passwordProblem = checks.of('password', password);

	/**
	 * Reads what the fields hold (a browser that filled saved details in may not have told the page yet) and checks them.
	 * Answers whether the form may be sent; if not, the messages show and the cursor is on the first field to fix.
	 */
	function checkFields(form: HTMLFormElement, fields: { password?: boolean } = {}): boolean {
		const typedEmail = fieldValue(form, 'email') ?? emailRef.current;
		setEmail(typedEmail);
		let typedPassword = passwordRef.current;
		if (fields.password) {
			typedPassword = fieldValue(form, 'password') ?? typedPassword;
			setPassword(typedPassword);
		}
		const username = byUsernameRef.current && fields.password === true;
		return checks.check(
			form,
			{
				email: !typedEmail.trim() ? t(username ? 'form.usernameMissing' : 'form.emailMissing') : !username && !looksLikeEmail(typedEmail) ? t('profile.email.invalid') : undefined,
				password: fields.password && !typedPassword ? t('form.passwordMissing') : undefined,
			},
			{ email: typedEmail, password: typedPassword },
		);
	}

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (loadingRef.current) return;
		if (!checkFields(event.currentTarget, { password: true })) return;
		setFailure(null);
		setFailureKind(null);
		setNotice(null);
		setLoading(true);
		try {
			const typed = emailRef.current.trim();
			await follow(await getBridge().signIn.start({ ...(byUsernameRef.current ? { email: '', username: typed } : { email: typed }), password: passwordRef.current, ...(workspace ? { workspace } : {}) }));
		} catch (error) {
			// The password is right, but the app's rules changed: a link to choose a new one is on its way.
			// An expired password says so; either way the link is on its way.
			if (isPasswordChangeRequired(error)) setMustChoose(isPasswordExpired(error) ? 'expired' : 'asked');
			else fail(error);
		} finally {
			setLoading(false);
		}
	}

	/** Sends the link to choose a new password again. The answer is the same whether or not the address has an account. */
	async function resendChoose() {
		if (loadingRef.current || !emailRef.current.trim()) return;
		setLoading(true);
		try {
			await getBridge().password.forgot(emailRef.current.trim(), { username: byUsernameRef.current });
			setMustChoose('resent');
		} catch (error) {
			fail(error);
		} finally {
			setLoading(false);
		}
	}

	/** Asks for a sign-in link to the address typed. The answer is the same whether or not it has an account. */
	async function sendLink(event?: FormEvent<HTMLFormElement> | { preventDefault(): void; currentTarget: unknown }) {
		event?.preventDefault();
		if (loadingRef.current) return;
		// The form's own Enter or button checks its field. The "Email me a code / link" row under the password form checks
		// that form's email field, and says under it what is missing: the row is never greyed out waiting for an address
		// (TBP-1284, as TBP-1103 for the submit buttons: a browser that filled the field in may not have told the page yet).
		const form = event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : passwordForm.current;
		if (form ? !checkFields(form) : !emailRef.current.trim()) return;
		setFailure(null);
		setNotice(null);
		setLoading(true);
		try {
			if (codeOfferedRef.current) setCodeStep(await getBridge().emailCode.request(emailRef.current.trim()));
			else {
				await getBridge().magicLink.start(emailRef.current.trim());
				setLinkSent(true);
			}
		} catch (error) {
			fail(error);
		} finally {
			setLoading(false);
		}
	}

	async function choose(id: string) {
		const current = choiceRef.current;
		if (current === null) return;
		// A workspace that requires its company login: this sign-in goes through it for that workspace.
		if (current.workspaces.find((each) => each.id === id)?.needs === 'required_connection') {
			setChoice(null);
			await startCompany({ workspace: id });
			return;
		}
		try {
			await follow(await current.choose(id));
			// Going on into the app (or handed to it): the list stays with its row busy until the app's page replaces it,
			// never a blank page with a spinner in between (TBP-1060). Whichever navigation gets there, this page is left.
			if (settledRef.current) {
				await leaving.current;
				await new Promise<void>(() => {});
			}
		} catch (error) {
			setChoice(null);
			fail(error);
		}
	}

	// TBP-998: the workspace requires sign-in by code. Read without the newer auth-core's type, so an older one still
	// compiles: it gives no reason, and the second step's own email screen is shown, which works the same.
	const workspaceCode = second !== null && (second as { readonly reason?: unknown }).reason === 'workspace_code';

	// TBP-996: what the credentials step shows after its email form, and whether the one "or" sits between them.
	const stepOpen = !linkSent && !ssoMode;
	const emailFormShown = stepOpen && (passwordOffered || linkOffered);
	const passkeyButton = stepOpen && passkeysOffered;
	const linkButton = stepOpen && passwordOffered && linkOffered;
	const companyButton = stepOpen && companyOffered;
	const socialButtons = stepOpen && social.length > 0;
	// TBP-1216: "Sign in with your phone", as the app chose to show it. A TV-like screen opens on the code (`option`),
	// `only` shows no form; on the way to the code page, or signing in for another app's request, the form as usual.
	const phoneMode = phoneSignInOf(options);
	const [tvLike, setTvLike] = useState(false);
	/** A phone-sized screen: the button is not shown there (the phone is what approves). */
	const [phoneSized, setPhoneSized] = useState(false);
	/** Opened or closed by the person; null: as the page opens. */
	const [phoneOpen, setPhoneOpen] = useState<boolean | null>(() => (emailChosen() ? false : null));
	const opening = firstView(phoneMode, { tvLike, toCodePage: isCodePage(readReturnTo(pageUrl.href, config?.returnToParam), authBase), forRequest: config?.signInRequests === true });
	const phoneShown = preview === undefined && (phoneOpen ?? opening === 'code');
	const phoneButton = stepOpen && !phoneSized && (preview !== undefined ? phoneMode === 'option' || phoneMode === 'only' : opening === 'form-with-button' || (opening === 'code' && phoneMode === 'option'));
	useEffect(() => {
		setTvLike(isTvLike());
		const small = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 40rem)') : null;
		setPhoneSized(small?.matches === true);
		const changed = () => setPhoneSized(small?.matches === true);
		small?.addEventListener?.('change', changed);
		return () => small?.removeEventListener?.('change', changed);
	}, []);
	const buttonsShown = phoneButton || passkeyButton || linkButton || companyButton || socialButtons || (noAccountWith !== null && options?.signUp !== false && !linkSent);

	const socialError = (message: string, error: unknown) => {
		setFailure(message);
		onError?.(error);
	};

	if (offering) return <PasskeyOffer onDone={() => void goOn()} messages={messages} className={className} style={style} />;
	if (linkedName !== null) {
		return (
			<AuthFormWrapper heading={null} className={className} style={style} data-bridge-sign-in-step="linked" {...rest}>
				<Alert variant="success">{t('social.linked', { provider: linkedName })}</Alert>
				<button
					type="button"
					className="bridge-btn bridge-btn-primary"
					data-bridge-linked-continue=""
					onClick={() => {
						setLinkedName(null);
						const step = afterLinked.current;
						if (step === null) void finish();
						else void followAfterLeak(step);
					}}
				>
					{t('secondStep.continue')}
				</button>
			</AuthFormWrapper>
		);
	}
	if (heldBack !== null) return <ReturnContinue url={heldBack} messages={messages} className={className} style={style} {...rest} />;
	if (mustChoose !== null) {
		return (
			<AuthFormWrapper heading={t('login.passwordChangeHeading')} className={className} style={style} data-bridge-sign-in-step="password-change" {...rest}>
				{failure ? <Alert variant="error">{failure}</Alert> : null}
				<Alert variant="info">{mustChoose === 'resent' ? t('login.passwordChangeSent') : mustChoose === 'expired' ? t('login.passwordExpired') : t('login.passwordChange')}</Alert>
				<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-password-change-resend="" onClick={() => void resendChoose()} disabled={loading}>
					{loading ? <Spinner size={16} /> : null} {t('login.passwordChangeResend')}
				</button>
				<div className="bridge-form-footer">
					<a href={forgotPasswordHref ?? `${authBase}/forgot-password`} className="bridge-link">
						{t('login.forgotPassword')}
					</a>
				</div>
			</AuthFormWrapper>
		);
	}
	if (settled && choice === null) {
		return (
			<AuthFormWrapper heading={null} className={className} style={style} {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
					<span>{t('login.submitting')}</span>
				</div>
			</AuthFormWrapper>
		);
	}
	if (leaked !== null) return <LeakedPasswordStep email={email.trim()} mode={leaked.mode} onNotNow={() => leaked?.then?.()} className={className} style={style} messages={messages} />;
	if (checkEmail !== null) {
		return (
			<CheckYourEmail
				email={checkEmail}
				reason={checkReason}
				onSignIn={onSignIn}
				className={className}
				style={style}
				messages={messages}
				footer={
					// Link required (D24): an address that already has an account signs in the way it always does, here, on this
					// page and its sign-in request, so the provider tried first is linked as the sign-in finishes. Inside the card,
					// under its text (TBP-1064).
					<p className="bridge-step-desc" data-bridge-check-email-sign-in="">
						{t('signup.loginPrompt')}{' '}
						<button type="button" className="bridge-link" onClick={() => setCheckEmail(null)}>
							{t('signup.loginLink')}
						</button>
					</p>
				}
			/>
		);
	}
	if (providerCode) {
		// TBP-1064: the provider did not confirm the address, so it is checked once, by the app's own code, right here.
		return (
			<EmailCodeScreen
				email={providerCode.step.email}
				resendIn={providerCode.step.resendIn}
				reason={providerCode.provider === null ? null : t('code.providerCheck', { provider: providerName(providerCode.provider) })}
				verify={async (code) => {
					const current = providerCodeRef.current;
					if (current === null) return;
					// Held while it finishes, as a provider's return is: the app's own guard must not move on before the passkey offer.
					setLoading(true);
					try {
						const next = await current.step.verify(code);
						setProviderCode(null);
						await follow(next);
					} finally {
						setLoading(false);
					}
				}}
				resend={async () => {
					const current = providerCodeRef.current;
					if (current === null) return 60;
					const next = { ...current, step: await current.step.resend() };
					setProviderCode(next);
					return next.step.resendIn;
				}}
				onBack={() => setProviderCode(null)}
				className={className}
				style={style}
				messages={messages}
				data-bridge-sign-in-step="provider-code"
			/>
		);
	}
	if (codeStep) {
		return (
			<EmailCodeScreen
				email={codeStep.email}
				resendIn={codeStep.resendIn}
				verify={async (code) => {
					const current = codeStepRef.current;
					if (current === null) return;
					const next = await current.verify(code);
					setCodeStep(null);
					await follow(next);
				}}
				resend={async () => {
					const current = codeStepRef.current;
					if (current === null) return 60;
					const next = await current.resend();
					setCodeStep(next);
					return next.resendIn;
				}}
				onBack={() => setCodeStep(null)}
				className={className}
				style={style}
				messages={messages}
				data-bridge-sign-in-step="email-code"
			/>
		);
	}
	if (second && second.next === 'second_step' && workspaceCode) {
		// TBP-998: the workspace requires sign-in by code: the code screen a sign-in by code shows, not the second step's.
		return (
			<EmailCodeScreen
				email={second.email ?? ''}
				resendIn={second.resendIn ?? 60}
				verify={async (code) => {
					const current = secondRef.current;
					if (current === null || current.next !== 'second_step') return;
					await follow(await current.verify(code));
				}}
				resend={async () => {
					const current = secondRef.current;
					if (current === null || current.next !== 'second_step') return 60;
					const next = await current.resend();
					await follow(next);
					return next.done === false && next.next === 'second_step' ? (next.resendIn ?? 60) : 60;
				}}
				onBack={() => setSecond(null)}
				className={className}
				style={style}
				messages={messages}
				data-bridge-sign-in-step="workspace-code"
			/>
		);
	}
	if (second) return <SecondStepForm step={second} onStep={(next) => void follow(next)} className={className} style={style} messages={messages} />;
	if (choice) {
		return (
			<AuthFormWrapper heading={t('workspace.chooseHeading')} className={className} style={style} data-bridge-sign-in-step="workspace" {...rest}>
				<WorkspaceChooser workspaces={choice.workspaces} onChoose={choose} messages={messages} />
			</AuthFormWrapper>
		);
	}
	if (optionsPending && !returning) {
		return (
			<AuthFormWrapper heading={heading === undefined ? t('login.heading') : heading} headingSnippet={headingSnippet} className={className} style={style} data-bridge-sign-in-step="loading" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="" role="status">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	if (returning) {
		return (
			<AuthFormWrapper heading={null} className={className} style={style} data-bridge-sign-in-step="returning" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="" role="status">
					<Spinner size={24} />
					<span>{t('login.submitting')}</span>
				</div>
			</AuthFormWrapper>
		);
	}
	if (phoneShown) {
		return (
			<DeviceSignIn
				className={className}
				style={style}
				messages={messages}
				onUseEmail={
					phoneMode === 'only'
						? undefined
						: () => {
								chooseEmail();
								setPhoneOpen(false);
							}
				}
				onSignedIn={() => void goOn()}
				data-bridge-sign-in-step="phone"
			/>
		);
	}


	return (
		<AuthFormWrapper
			heading={heading === undefined ? t('login.heading') : heading}
			headingSnippet={headingSnippet}
			logo={showLogo ? (options?.app.logo ?? null) : null}
			className={className}
			style={style}
			data-bridge-sign-in-step="credentials"
			{...rest}
		>
			{notice ? <Alert variant="info">{notice}</Alert> : null}
			{failure ? (
				<Alert variant="error" data-error-kind={failureKind}>
					{failure}
					{support ? (
						<span className="bridge-support-contact" data-bridge-support-contact="">
							{t('login.suspended.contact')}{' '}
							<a href={support.href} className="bridge-link" rel="noopener noreferrer" target={support.href.startsWith('mailto:') ? undefined : '_blank'}>
								{support.label}
							</a>
						</span>
					) : null}
				</Alert>
			) : null}
			{ssoMode ? (
				<form
					noValidate
					onSubmit={(event) => {
						event.preventDefault();
						if (!loadingRef.current && checkFields(event.currentTarget)) void startCompany({ email: emailRef.current.trim() });
					}}
					data-bridge-sso-form=""
				>
					<p className="bridge-step-desc">{t('company.emailPrompt')}</p>
					<div className="bridge-form-group">
						<label htmlFor="login-sso-email">{t('field.email')}</label>
						<input
							id="login-sso-email"
							name="email"
							type="email"
							autoComplete="username"
							placeholder={t('placeholder.email')}
							required
							value={email}
							onChange={(event) => setEmail(event.currentTarget.value)}
							disabled={loading}
							aria-invalid={emailProblem ? 'true' : undefined}
							aria-describedby={emailProblem ? 'login-sso-email-problem' : undefined}
						/>
						<FieldError id="login-sso-email-problem" field="email" message={emailProblem} />
					</div>
					<button type="submit" className="bridge-btn bridge-btn-primary" data-bridge-sso-continue="" disabled={loading}>
						{loading ? <Spinner size={16} /> : null} {t('company.continue')}
					</button>
					<div className="bridge-forgot-row">
						<button
							type="button"
							className="bridge-link"
							data-bridge-sso-back=""
							onClick={() => {
								setSsoMode(false);
								setFailure(null);
								checks.clear();
							}}
						>
							{t('company.back')}
						</button>
					</div>
				</form>
			) : linkSent ? (
				<Alert variant="info">{t('magicLink.sent')}</Alert>
			) : passwordOffered ? (
				<form noValidate onSubmit={(event) => void submit(event)} ref={passwordForm}>
					<div className="bridge-form-group">
						{byUsername ? (
							<>
								<label htmlFor="login-email">{t('field.username')}</label>
								<input
									id="login-email"
									name="email"
									type="text"
									autoComplete="username"
									autoCapitalize="none"
									spellCheck={false}
									required
									value={email}
									onChange={(event) => setEmail(event.currentTarget.value)}
									disabled={loading}
									aria-invalid={emailProblem ? 'true' : undefined}
									aria-describedby={emailProblem ? 'login-email-problem' : undefined}
									data-bridge-sign-in-username=""
								/>
							</>
						) : (
							<>
								<label htmlFor="login-email">{t('field.email')}</label>
								<input
									id="login-email"
									name="email"
									type="email"
									autoComplete={emailAutocomplete}
									placeholder={t('placeholder.email')}
									required
									value={email}
									onChange={(event) => setEmail(event.currentTarget.value)}
									disabled={loading}
									aria-invalid={emailProblem ? 'true' : undefined}
									aria-describedby={emailProblem ? 'login-email-problem' : undefined}
								/>
							</>
						)}
						<FieldError id="login-email-problem" field="email" message={emailProblem} />
					</div>
					<div className="bridge-form-group">
						<label htmlFor="login-password">{t('field.password')}</label>
						<PasswordInput
							id="login-password"
							name="password"
							autoComplete="current-password"
							placeholder={t('placeholder.password')}
							required
							value={password}
							onChange={(event) => setPassword(event.currentTarget.value)}
							disabled={loading}
							showLabel={t('action.showPassword')}
							hideLabel={t('action.hidePassword')}
							aria-invalid={passwordProblem ? 'true' : undefined}
							aria-describedby={passwordProblem ? 'login-password-problem' : undefined}
						/>
						<FieldError id="login-password-problem" field="password" message={passwordProblem} />
					</div>
					<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
						{loading ? (
							<>
								<Spinner size={16} /> {t('login.submitting')}
							</>
						) : (
							t('login.submit')
						)}
					</button>
					{showForgotPassword ? (
						<div className="bridge-forgot-row">
							<a href={forgotPasswordHref ?? `${authBase}/forgot-password`} className="bridge-link" data-bridge-forgot-link="" onClick={() => carryEmail(emailRef.current)}>
								{t('login.forgotPassword')}
							</a>
						</div>
					) : null}
				</form>
			) : linkOffered ? (
				<form noValidate onSubmit={(event) => void sendLink(event)} data-bridge-magic-link-form="">
					<div className="bridge-form-group">
						<label htmlFor="login-email">{t('field.email')}</label>
						<input
							id="login-email"
							name="email"
							type="email"
							autoComplete={emailAutocomplete}
							placeholder={t('placeholder.email')}
							required
							value={email}
							onChange={(event) => setEmail(event.currentTarget.value)}
							disabled={loading}
							aria-invalid={emailProblem ? 'true' : undefined}
							aria-describedby={emailProblem ? 'login-email-problem' : undefined}
						/>
						<FieldError id="login-email-problem" field="email" message={emailProblem} />
					</div>
					<button type="submit" className="bridge-btn bridge-btn-primary" data-bridge-magic-link-send="" disabled={loading}>
						{loading ? <Spinner size={16} /> : null} {codeOffered ? t('magicLink.sendCode') : t('magicLink.send')}
					</button>
				</form>
			) : passkeysOffered ? (
				<form
					noValidate
					onSubmit={(event) => {
						event.preventDefault();
						showPressed(event.currentTarget);
						void signInWithPasskey();
					}}
					data-bridge-passkey-form=""
				>
					<div className="bridge-form-group">
						<label htmlFor="login-email">{t('field.email')}</label>
						<input id="login-email" name="email" type="email" autoComplete={emailAutocomplete} placeholder={t('placeholder.email')} value={email} onChange={(event) => setEmail(event.currentTarget.value)} disabled={loading} />
					</div>
				</form>
			) : null}

			{/*
			  TBP-996: as the sign-in screen shipped on the hosted page (bridge-svelte 0.x LoginForm) draws it: the email form,
			  one "or", then every other way as a full-width row. Never an "or" between two buttons.
			*/}
			{buttonsShown ? (
				<>
					{emailFormShown ? (
						<div className="bridge-divider" data-bridge-sign-in-or="">
							{t('magicLink.or')}
						</div>
					) : null}
					<div className="bridge-sign-in-buttons" data-bridge-sign-in-buttons="">
						{phoneButton ? (
							<div className="bridge-sso-row">
								<button
									type="button"
									className="bridge-btn bridge-btn-secondary bridge-sso-btn"
									data-bridge-phone-sign-in=""
									onClick={() => {
										if (preview === undefined) setPhoneOpen(true);
									}}
									disabled={loading}
								>
									<svg className="bridge-way-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2" width="12" height="20" rx="2" /><path d="M11 18h2" /></svg>
									{t('phone.button')}
								</button>
							</div>
						) : null}
						{passkeyButton ? (
							<div className="bridge-sso-row">
								<button type="button" className={`bridge-btn ${emailFormShown ? 'bridge-btn-secondary' : 'bridge-btn-primary'} bridge-sso-btn`} data-bridge-passkey-sign-in="" onClick={() => void signInWithPasskey()} disabled={loading}>
									<PasskeyIcon />
									{t('passkey.signIn')}
								</button>
							</div>
						) : null}
						{linkButton ? (
							<div className="bridge-sso-row">
								<button type="button" className="bridge-btn bridge-btn-secondary bridge-sso-btn" data-bridge-magic-link-send="" onClick={() => void sendLink()} disabled={loading}>
									<svg className="bridge-way-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
									{codeOffered ? t('magicLink.sendCode') : t('magicLink.send')}
								</button>
							</div>
						) : null}
						{noAccountWith !== null && options?.signUp !== false && !linkSent ? (
							<div data-bridge-social-create="">
								<ProviderButtons providers={[noAccountWith]} intent="sign-up" wording="sign-up" disabled={loading} onError={socialError} messages={messages} />
								{/* This button makes an account, so it is a sign-up (owner, 2 Dec, TBP-1081): the app's terms line, as on the sign-up form. */}
								<TermsNotice notice={options?.signUpNotice} appName={options?.app.name} messages={messages} />
							</div>
						) : null}
						{companyButton ? (
							<div className="bridge-sso-row">
								<button
									type="button"
									className="bridge-btn bridge-btn-secondary bridge-sso-btn"
									data-bridge-sso-sign-in=""
									onClick={() => {
										setSsoMode(true);
										setFailure(null);
										setNotice(null);
										checks.clear();
									}}
									disabled={loading}
								>
									<svg className="bridge-way-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z" /><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2" /><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" /><path d="M10 6h4M10 10h4M10 14h4M10 18h4" /></svg>
									{t('company.signIn')}
								</button>
							</div>
						) : null}
						{socialButtons ? <SocialButtons providers={social} disabled={loading} onError={socialError} messages={messages} /> : null}
					</div>
				</>
			) : null}

			{footer !== undefined && footer !== null ? (
				footer
			) : signUpShown ? (
				<div className="bridge-form-footer">
					{t('login.signupPrompt')}{' '}
					<a href={signupHref ?? `${authBase}/sign-up`} className="bridge-link">
						{t('login.signupLink')}
					</a>
				</div>
			) : null}
		</AuthFormWrapper>
	);
}
