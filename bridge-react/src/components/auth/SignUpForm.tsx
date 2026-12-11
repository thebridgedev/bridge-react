/**
 * Sign up with email and password. Nothing is made until the person proves the address: Bridge emails a link to the
 * app's verify-email page, which finishes the sign-up in this browser and signs in in the tab the link opened. This tab
 * is told, and goes on signed in too (or, when the session lives in that tab only, says so). The answer is the same
 * whether or not the address already has an account, so the form never says which.
 *
 * On an app set to codes, the form asks for the address (and names) first: Bridge emails a six-digit code, typed here on
 * a code screen, and then, when the app takes passwords, the person chooses one against the app's checklist. The
 * sign-up finishes signed in, in this tab.
 *
 * Passkey first (TBP-862): on an app with passkeys, in a browser that can make them, the step after the code is "Create
 * a passkey", with "Set a password instead" underneath (or, on an app without passwords, going on without one). A
 * passkey made here is the account's only credential: no password at all. Where the browser cannot make passkeys, the
 * password is asked as before.
 *
 * With `invite`, it signs the person up from an invite instead: the invite's link proved the address, so there is no
 * email field and no email to wait for, and the person lands signed in, in the inviting workspace.
 *
 * Login security: when the app's sign-up protection is on Block, the form runs the invisible bot check (Cloudflare
 * Turnstile) and sends its answer; it also sends how long the form took and a field people never see, which Bridge
 * scores on its servers. A password from a public data leak is refused, or on Warn taken once the person confirms. A
 * meter shows how strong the password is, never "strong" for one the app's rules refuse.
 */
import { useConfig } from '../../react/hooks.js';
import { emailConfirmationOf, hostedPageRedirect, isBridgeError, type SignInOptions, type SignInStep, type SignUpCodeStep, type SignUpFields, type WorkspaceChoice } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { decimalOnly, fieldValue, looksLikeEmail, wholeNumberOnly } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { onSignUpFinished } from '../../core/link-relay.js';
import { botAnswer } from '../../core/login-security.js';
import { passwordHintOf } from '../../core/password-hint.js';
import { currentUrl, goto } from '../../core/router.js';
import { session } from '../../core/stores.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { FieldError } from '../shared/FieldError.js';
import { PasswordHint } from '../shared/PasswordHint.js';
import { PasswordInput } from '../shared/PasswordInput.js';
import { PasswordStrength } from '../shared/PasswordStrength.js';
import { Spinner } from '../shared/Spinner.js';
import { TermsNotice } from '../shared/TermsNotice.js';
import { BotCheck } from './BotCheck.js';
import { EmailCodeScreen } from './EmailCodeScreen.js';
import { handOff, heldReturn } from './finish-link.js';
import { ReturnContinue } from './ReturnContinue.js';
import { SecondStepForm } from './SecondStepForm.js';
import { SocialButtons } from './SocialButtons.js';
import { useLive } from './use-live.js';
import { WorkspaceChooser } from './WorkspaceChooser.js';

/** Where a visit came from: campaign tags as strings, and the visitor's marketing consent (auth-core's sign-up attribution). */
interface SignUpAttribution {
	readonly first: Readonly<Record<string, string>>;
	readonly last?: Readonly<Record<string, string>>;
	readonly marketingConsent: boolean;
}

export interface SignUpFormProps extends HTMLAttributes<HTMLDivElement> {
	heading?: string | null;
	headingSnippet?: ReactNode;
	/** Show the app's logo (from its App Properties in the dashboard) above the form. @default true; `false` when your page draws it itself */
	showLogo?: boolean;
	/** Ask for first and last name. @default true */
	showNameFields?: boolean;
	/** The new person's own workspace: `true` makes one with no name yet, `'ask'` asks for its name, `false` makes none. @default true */
	workspace?: boolean | 'ask';
	/** An invite's token: sign the person up from the invite. The address is the invite's, so no email field is shown and no email is sent. */
	invite?: string;
	/** With `invite`: called once signed in. Without it, the page goes to `auth.afterSignIn`. */
	onSignIn?: () => void;
	showLoginLink?: boolean;
	loginHref?: string;
	/**
	 * Where the visit came from, sent with the sign-up for your sign-up reports: campaign tags and the visitor's marketing
	 * consent. A function is read when the form is sent. Leave out for none.
	 */
	attribution?: SignUpAttribution | (() => SignUpAttribution | undefined);
	/**
	 * The sign-in request this page answers for a CLI or an assistant being connected, if any (a function is read when the
	 * form is sent). The address is then proved by an emailed code typed here, whatever the app's emails carry, so the
	 * sign-up works whichever device reads the email; the request is approved after, as before. Leave out for none.
	 */
	connectRequest?: string | (() => string | undefined | null);
	/**
	 * The plan the new workspace starts on, by its key: a plan-specific sign-up link. Bridge applies it when the app offers
	 * that plan, and otherwise ignores it. @default the page address's `signupPlan` (or `plan`), if any
	 */
	plan?: string;
	/**
	 * With a plan, which of its prices: its currency (`EUR`) and interval (`month`), both or neither.
	 * @default the page address's `signupCurrency` (or `currency`) and `signupRecurrenceInterval` (or `recurrenceInterval`)
	 */
	currency?: string;
	interval?: 'day' | 'week' | 'month' | 'year';
	/** Called once the email is sent. */
	onSent?: (email: string) => void;
	onError?: (error: unknown) => void;
	footer?: ReactNode;
	/**
	 * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
	 * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place
	 * the PasswordStrength component yourself.
	 */
	passwordStrength?: boolean;
	messages?: BridgeMessages;
	/**
	 * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no
	 * options, no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in
	 * page; put it where nobody can use it (`inert`). @default none: the form asks Bridge for the app's options
	 */
	preview?: SignInOptions;
	/** With `preview`: the fields the sign-up asks, as `signUp.fields()` answers them. @default first and last name, optional */
	previewFields?: SignUpFields;
}

type OwnField = SignUpFields['own'][number];
type After = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;

/** What each own field takes: the right keypad on a phone; numbers only as typed (numbersOnly); never type="number" (its spinner). */
const inputOf = (type: OwnField['type']): { type: string; inputMode?: 'numeric' | 'decimal' } =>
	type === 'integer' ? { type: 'text', inputMode: 'numeric' } : type === 'number' ? { type: 'text', inputMode: 'decimal' } : type === 'email' ? { type: 'email' } : type === 'phone' ? { type: 'tel' } : { type: 'text' };
/** An own field's label as the app's developer typed it, starting with a capital (TBP-1085): "size" shows as "Size". */
const labelOf = (field: OwnField): string => {
	const label = (field.userLabel || field.label).trim();
	return label.charAt(0).toLocaleUpperCase() + label.slice(1);
};

export function SignUpForm({
	heading = undefined,
	headingSnippet,
	showLogo = true,
	showNameFields = true,
	workspace = true,
	invite = undefined,
	onSignIn,
	showLoginLink = true,
	loginHref = undefined,
	attribution = undefined,
	connectRequest = undefined,
	plan = undefined,
	currency = undefined,
	interval = undefined,
	onSent,
	onError,
	footer,
	passwordStrength = true,
	messages,
	preview = undefined,
	previewFields = undefined,
	className,
	style,
	...rest
}: SignUpFormProps) {
	const t = useTranslator(messages);

	function attributionOf(): { attribution?: SignUpAttribution } {
		const given = typeof attribution === 'function' ? attribution() : attribution;
		return given === undefined ? {} : { attribution: given };
	}

	function connectRequestOf(): { connectRequest?: string } {
		const given = typeof connectRequest === 'function' ? connectRequest() : connectRequest;
		return typeof given === 'string' && given !== '' ? { connectRequest: given } : {};
	}

	/** The plan to sign up for: the `plan` prop, else the address's `signupPlan` or `plan`, as plan-specific links name it. */
	function planOf(): { plan?: string; currency?: string; interval?: 'day' | 'week' | 'month' | 'year' } {
		const params = currentUrl().searchParams;
		const chosen = plan ?? params.get('signupPlan') ?? params.get('plan') ?? '';
		if (chosen === '') return {};
		const money = currency ?? params.get('signupCurrency') ?? params.get('currency') ?? '';
		const every = (interval ?? params.get('signupRecurrenceInterval') ?? params.get('recurrenceInterval') ?? '').toLowerCase();
		const known = (['day', 'week', 'month', 'year'] as const).find((each) => each === every);
		return money === '' || known === undefined ? { plan: chosen } : { plan: chosen, currency: money, interval: known };
	}
	const config = useConfig();
	const authBase = config?.authBase ?? '/auth';
	/** The sign-in page as an address, with this page's query (a hosted sign-in's request): where a provider's answer is finished. */
	function signInPage(): string {
		const here = currentUrl();
		const at = new URL(loginHref ?? `${authBase}/sign-in`, here.href);
		if (at.search === '') at.search = here.search;
		return `${at.origin}${at.pathname}${at.search}`;
	}

	const [email, setEmail, emailRef] = useLive('');
	const [password, setPassword, passwordRef] = useLive('');
	const [firstName, setFirstName, firstNameRef] = useLive('');
	const [lastName, setLastName, lastNameRef] = useLive('');
	const [workspaceName, setWorkspaceName, workspaceNameRef] = useLive('');
	const [loading, setLoading, loadingRef] = useLive(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [sentTo, setSentTo] = useState<string | null>(null);
	const [options, setOptions, optionsRef] = useLive<SignInOptions | null>(null);
	/** Until the app's options are read (or could not be): the form is not drawn with guessed fields, which would show a
	 *  password field to a code app or leave out the providers for a moment (TBP-1083). An invite and a preview are drawn at once. */
	const [optionsPending, setOptionsPending] = useState(preview === undefined && !invite);
	/** The bot check's answer, when the app asks for one; a new one is made after each sign-up sent. */
	const bot = useRef(botAnswer()).current;
	const [botRound, setBotRound] = useState(0);
	// A preview loads no bot check: it is invisible on the page, and the preview starts nothing.
	const botCheck = invite || preview !== undefined ? undefined : options?.botCheck;
	/** A field people never see: a script that fills in every field fills it in too. */
	const [website, setWebsite, websiteRef] = useLive('');
	const openedAt = useRef(Date.now());
	/** The password Bridge said is in a public leak, on Warn: the person may use it anyway. */
	const [leakedFor, setLeakedFor] = useState<string | null>(null);
	const confirmLeak = leakedFor !== null && leakedFor === password;
	// The app's user fields: which built-in ones the form asks, and the app's own that are on. Until read: as before.
	const [fields, setFields, fieldsRef] = useLive<SignUpFields | null>(null);
	const [username, setUsername, usernameRef] = useLive('');
	const [phoneNumber, setPhoneNumber, phoneNumberRef] = useLive('');
	const [ownValues, setOwnValues, ownValuesRef] = useLive<Record<string, string>>({});
	const askedOf = (found: SignUpFields | null) => found?.builtIn ?? { firstName: 'optional', lastName: 'optional', username: 'off', phoneNumber: 'off' };
	const asked = askedOf(fields);
	const askFirst = showNameFields && asked.firstName !== 'off';
	const askLast = showNameFields && asked.lastName !== 'off';

	/** Our own check of an own field's value (TBP-1085); Bridge checks it again. */
	function ownProblem(field: OwnField, values: Record<string, string>): string | undefined {
		const label = labelOf(field);
		const raw = values[field.label] ?? '';
		if (field.type === 'boolean') return field.asked === 'required' && raw !== 'true' ? t('form.fieldMissing', { label }) : undefined;
		const value = raw.trim();
		if (value === '') return field.asked === 'required' ? t('form.fieldMissing', { label }) : undefined;
		if (field.type === 'integer' && !/^-?[0-9]+$/.test(value)) return t('form.wholeNumber', { label });
		if (field.type === 'number' && !/^-?[0-9]+(\.[0-9]+)?$/.test(value)) return t('form.number', { label });
		if (field.type === 'email' && !looksLikeEmail(value)) return t('form.emailField', { label });
		if (field.type === 'phone' && !/^\+?[0-9 ()-]{5,}$/.test(value)) return t('form.phoneField', { label });
		return undefined;
	}

	// TBP-1085: every field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
	const checks = useFieldChecks();
	/** What blocks a new password before it is sent: missing, or the first rule it still breaks (TBP-1045). */
	function passwordBlock(typed: string): string | undefined {
		if (!typed) return t('form.newPasswordMissing');
		const hint = passwordHintOf(optionsRef.current?.password, typed, emailRef.current.trim() || null);
		return hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined;
	}
	/** The app's minimum password length, for the new-password hint (TBP-1042). */
	const minLength = options?.password?.minLength ?? 8;

	/** Bridge's answer about the password (its rules, a leaked password): under the password field, not at the top. */
	function passwordAnswer(error: unknown): boolean {
		if (!(isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules'))) return false;
		checks.add('password', errorMessage(error, t, 'signup.error.create'), passwordRef.current);
		return true;
	}

	/** Whether the app takes passwords, whether it is set to codes, and so whether the first form asks for the password. */
	const formOf = (found: SignInOptions | null) => {
		const passwordTaken = found === null || found.methods.includes('password');
		const codeApp = !invite && found !== null && emailConfirmationOf(found) === 'code';
		return { passwordTaken, codeApp, passwordOffered: passwordTaken && !codeApp };
	};
	/** An app that offers sign-in links only takes no password: the person signs in by link. */
	const { passwordTaken, passwordOffered } = formOf(options);
	/** The sign-up's code, waiting to be typed; then the password it asks for; then the steps that follow. */
	const [codeStep, setCodeStep, codeStepRef] = useLive<SignUpCodeStep | null>(null);
	const [choosingPassword, setChoosingPassword] = useState(false);
	/** The code was right, and the app and this browser can make passkeys: one first, or a password instead (TBP-862). */
	const [offeringPasskey, setOfferingPasskey] = useState(false);
	/** Whether to ask for a passkey first: the app offers passkeys and this browser can make them. */
	async function passkeyFirst(): Promise<boolean> {
		const found = optionsRef.current;
		return found !== null && found.methods.includes('passkeys') && (await getBridge().passkeys.supported());
	}
	const [after, setAfter] = useState<After | null>(null);
	const [choice, setChoice, choiceRef] = useLive<{ workspaces: readonly WorkspaceChoice[]; choose: (id: string) => Promise<SignInStep> } | null>(null);
	const [heldBack, setHeldBack] = useState<string | null>(null);
	const [settled, setSettled] = useState(false);

	/** Where a finished code sign-up goes: as a sign-in does (the request's return, a workspace, a second step, the app). */
	function follow(step: SignInStep) {
		const held = heldReturn(step);
		if (held !== null) {
			setHeldBack(held);
			return;
		}
		if (handOff(step)) {
			setSettled(true);
			return;
		}
		if (step.done) {
			setSettled(true);
			if (onSignIn) onSignIn();
			else void goto(config?.afterSignIn ?? '/', { invalidateAll: true });
			return;
		}
		setCodeStep(null);
		setChoosingPassword(false);
		setOfferingPasskey(false);
		if (step.next === 'workspace') setChoice({ workspaces: step.workspaces, choose: step.choose });
		else if (step.next === 'second_step' || step.next === 'second_step_setup') setAfter(step);
	}

	async function verifyCode(code: string) {
		const current = codeStepRef.current;
		if (current === null) return;
		try {
			follow(await current.verify(code, undefined, { passkeyFirst: await passkeyFirst() }));
		} catch (error) {
			// The code was right: the address is proved, and a passkey comes next, or the password.
			if (isBridgeError(error) && error.code === 'passkey_offered') {
				setOfferingPasskey(true);
				return;
			}
			if (isBridgeError(error) && error.code === 'password_required') {
				setChoosingPassword(true);
				return;
			}
			throw error;
		}
	}

	/** Makes the new account's passkey on this device: signed up with it, no password. A closed dialog makes nothing. */
	async function createPasskey() {
		const current = codeStepRef.current;
		if (loadingRef.current || current === null) return;
		setFailure(null);
		setLoading(true);
		try {
			follow(await current.createPasskey());
		} catch (error) {
			setFailure(isBridgeError(error, 'cancelled') || isBridgeError(error, 'not-supported') ? t('signup.passkeyFailed') : errorMessage(error, t, 'signup.passkeyFailed'));
			onError?.(error);
		} finally {
			setLoading(false);
		}
	}

	/** On an app without passwords: signed up with neither; the person signs in by email next time. */
	async function withoutPasskey() {
		const current = codeStepRef.current;
		if (loadingRef.current || current === null) return;
		setFailure(null);
		setLoading(true);
		try {
			follow(await current.finishWithoutPasskey());
		} catch (error) {
			// A field Bridge refused: the username taken, or a value not of its field's type, said as Bridge says it.
			setFailure(isBridgeError(error) && error.code === 'username_taken' ? t('signup.error.usernameTaken') : isBridgeError(error) && error.code === 'invalid_field' ? error.message : errorMessage(error, t, 'signup.error.create'));
			onError?.(error);
		} finally {
			setLoading(false);
		}
	}

	async function choosePassword(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (loadingRef.current) return;
		const form = event.currentTarget;
		const typed = fieldValue(form, 'password') ?? passwordRef.current;
		setPassword(typed);
		if (!checks.check(form, { password: passwordBlock(typed) }, { password: typed })) return;
		await sendChosenPassword(false);
	}

	/** The password chosen after the code; one from a public leak is caught here too, and on Warn may be used anyway (TBP-85). */
	async function sendChosenPassword(acceptLeaked: boolean) {
		const current = codeStepRef.current;
		if (loadingRef.current || current === null) return;
		setFailure(null);
		setLoading(true);
		const typed = passwordRef.current;
		try {
			follow(await current.choosePassword(typed, acceptLeaked ? { acceptLeaked: true } : {}));
		} catch (error) {
			setLeakedFor(isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? typed : null);
			if (!passwordAnswer(error)) setFailure(errorMessage(error, t, 'signup.error.create'));
			onError?.(error);
		} finally {
			setLoading(false);
		}
	}
	// An invite is its own way in, whether or not the app takes sign-ups.
	const closed = !invite && options !== null && !options.signUp;
	/** The email link finished the sign-up in another tab of this browser (link-relay). */
	const [confirmed, setConfirmed] = useState(false);
	const stopRelay = useRef<(() => void) | null>(null);
	const stopSession = useRef<(() => void) | null>(null);

	/** Once the link finished the sign-up in another tab: on, signed in, when the session reached this tab too. */
	function afterConfirmed() {
		setConfirmed(true);
		stopSession.current?.();
		// The session reaches this tab on its own, in memory mode too (the tabs hand each other the access token): when it does, go on signed in.
		let left = false;
		stopSession.current = session.subscribe((state) => {
			if (left || state.status !== 'signed-in') return;
			left = true;
			if (onSignIn) onSignIn();
			else void goto(config?.afterSignIn ?? '/', { invalidateAll: true });
		});
	}

	/** The app's sign-in options, once asked: they decide which fields the form asks (a code app asks no password at first). */
	const optionsArrived = useRef<Promise<unknown>>(Promise.resolve());
	const mountedOnce = useRef(false);

	useEffect(() => {
		if (!mountedOnce.current) {
			mountedOnce.current = true;
			openedAt.current = Date.now();
			// A preview (TBP-1083): the given options and fields, and nothing asked.
			if (preview !== undefined) {
				setOptions(preview);
				if (previewFields !== undefined) setFields(previewFields);
			} else {
				const bridge = getBridge();
				if (!invite) {
					bridge.signUp
						.fields()
						.then((found) => setFields(found))
						.catch(() => undefined);
				}
				optionsArrived.current = bridge.signIn
					.options()
					.then(async (found) => {
						// Bridge's own page, opened for an app whose users sign in in the app, with no sign-in request and no
						// invite: on to the app's own sign-in page.
						if (config?.signInRequests && !invite) {
							const away = hostedPageRedirect(found, location.href, (await bridge.request.current()) !== null);
							if (away !== null) {
								location.replace(away);
								return;
							}
						}
						setOptions(found);
					})
					.catch(() => undefined)
					.finally(() => setOptionsPending(false));
			}
		}
		return () => {
			stopRelay.current?.();
			stopRelay.current = null;
			stopSession.current?.();
			stopSession.current = null;
		};
		// Once per mount, as bridge-svelte's onMount and onDestroy.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (loadingRef.current) return;
		const form = event.currentTarget;
		// Pressed before the app's options arrived: wait for them, so the form checks the fields it really asks.
		if (optionsRef.current === null) {
			await optionsArrived.current.catch(() => undefined);
			await new Promise<void>((resolve) => setTimeout(resolve, 0));
		}
		if (!checkForm(form)) return;
		await send(false);
	}

	/**
	 * Reads what the fields hold (a browser that filled saved details in may not have told the page yet, TBP-1103) and
	 * checks each one (TBP-1085). Answers whether the form may be sent; if not, each field says what blocks it and the
	 * cursor is on the first.
	 */
	function checkForm(form: HTMLFormElement): boolean {
		const read = (name: string, value: string): string => fieldValue(form, name) ?? value;
		const now = askedOf(fieldsRef.current);
		const offered = formOf(optionsRef.current).passwordOffered;
		const first = showNameFields && now.firstName !== 'off';
		const last = showNameFields && now.lastName !== 'off';
		const typedEmail = invite ? emailRef.current : read('email', emailRef.current);
		const typedPassword = offered ? read('password', passwordRef.current) : passwordRef.current;
		const typedFirst = first ? read('firstName', firstNameRef.current) : firstNameRef.current;
		const typedLast = last ? read('lastName', lastNameRef.current) : lastNameRef.current;
		setEmail(typedEmail);
		setPassword(typedPassword);
		setFirstName(typedFirst);
		setLastName(typedLast);
		const found: Record<string, string | undefined> = {};
		const values: Record<string, string> = {};
		if (first && !invite) {
			found['firstName'] = now.firstName === 'required' && !typedFirst.trim() ? t('form.firstNameMissing') : undefined;
			values['firstName'] = typedFirst;
		}
		if (last && !invite) {
			found['lastName'] = now.lastName === 'required' && !typedLast.trim() ? t('form.lastNameMissing') : undefined;
			values['lastName'] = typedLast;
		}
		if (!invite && now.username !== 'off') {
			const name = usernameRef.current.trim();
			found['username'] = name === '' ? (now.username === 'required' ? t('form.usernameMissing') : undefined) : /^[A-Za-z0-9_-]{2,40}$/.test(name) ? undefined : t('form.usernameInvalid');
			values['username'] = usernameRef.current;
		}
		if (!invite) {
			found['email'] = !typedEmail.trim() ? t('form.emailMissing') : looksLikeEmail(typedEmail) ? undefined : t('profile.email.invalid');
			values['email'] = typedEmail;
		}
		if (offered) {
			found['password'] = passwordBlock(typedPassword);
			values['password'] = typedPassword;
		}
		if (!invite && now.phoneNumber === 'required') {
			found['phoneNumber'] = phoneNumberRef.current.trim() ? undefined : t('form.phoneMissing');
			values['phoneNumber'] = phoneNumberRef.current;
		}
		if (!invite) {
			for (const field of fieldsRef.current?.own ?? []) {
				found[`own-${field.label}`] = ownProblem(field, ownValuesRef.current);
				values[`own-${field.label}`] = ownValuesRef.current[field.label] ?? '';
			}
		}
		return checks.check(form, found, values);
	}
	const problemOf = (name: string, value: string | undefined): string | null => checks.of(name, value ?? '');

	async function send(acceptLeaked: boolean) {
		if (loadingRef.current) return;
		setFailure(null);
		setLoading(true);
		const found = optionsRef.current;
		const now = askedOf(fieldsRef.current);
		const check = invite || preview !== undefined ? undefined : found?.botCheck;
		const typedPassword = passwordRef.current;
		const secret = formOf(found).passwordOffered ? { password: typedPassword } : {};
		const address = emailRef.current.trim();
		const first = firstNameRef.current.trim();
		const last = lastNameRef.current.trim();
		const names = {
			...(first ? { firstName: first } : {}),
			...(last ? { lastName: last } : {}),
		};
		const own = ownValuesRef.current;
		try {
			const leak = acceptLeaked ? { acceptLeaked: true } : {};
			if (invite) {
				// Signed in at once, in the inviting workspace: the invite's link proved the address.
				await getBridge().invites.signUp({ token: invite, ...secret, ...names, ...leak });
				if (onSignIn) onSignIn();
				else void goto(config?.afterSignIn ?? '/', { invalidateAll: true });
				return;
			}
			// On Block, the bot check's answer (it waits a moment for one); without one Bridge refuses, and the form says so.
			const turnstileToken = check === undefined ? '' : await bot.take();
			const customParams = (fieldsRef.current?.own ?? []).flatMap((field) => {
				const value = field.type === 'boolean' ? (own[field.label] === 'true' ? 'true' : own[field.label] === undefined ? '' : 'false') : (own[field.label] ?? '').trim();
				return value === '' ? [] : [{ label: field.label, value }];
			});
			const name = usernameRef.current.trim();
			const phone = phoneNumberRef.current.trim();
			const started = await getBridge().signUp.start({
				email: address,
				...secret,
				...names,
				...leak,
				...(turnstileToken === '' ? {} : { turnstileToken }),
				formMs: Date.now() - openedAt.current,
				website: websiteRef.current,
				...(now.username !== 'off' && name ? { username: name } : {}),
				...(now.phoneNumber !== 'off' && phone ? { phoneNumber: phone } : {}),
				...(customParams.length === 0 ? {} : { customParams }),
				...(workspace === 'ask' ? { workspace: workspaceNameRef.current.trim() || true } : workspace ? { workspace: true } : {}),
				...attributionOf(),
				...planOf(),
				...connectRequestOf(),
			});
			onSent?.(address);
			// An app set to codes: the code is typed here.
			if ('verify' in started) {
				setCodeStep(started);
				return;
			}
			setSentTo(address);
			// The email link opens in a new tab, which finishes the sign-up there and tells this one.
			if (config !== null && config !== undefined && stopRelay.current === null) stopRelay.current = onSignUpFinished(config.issuer, afterConfirmed);
		} catch (error) {
			setLeakedFor(isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? typedPassword : null);
			if (!passwordAnswer(error)) setFailure(errorMessage(error, t, 'signup.error.create'));
			onError?.(error);
		} finally {
			setLoading(false);
			// Each answer of the bot check works once.
			if (check !== undefined) setBotRound((round) => round + 1);
		}
	}

	const optional = <span className="bridge-optional">{t('form.optional')}</span>;
	const userInputs = [email, firstName, lastName].filter((each) => each.trim() !== '');

	if (heldBack !== null) return <ReturnContinue url={heldBack} messages={messages} className={className} style={style} {...rest} />;
	if (settled) {
		return (
			<AuthFormWrapper heading={null} className={className} style={style} {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	if (after) return <SecondStepForm step={after} onStep={follow} className={className} style={style} messages={messages} />;
	if (choice) {
		return (
			<AuthFormWrapper heading={t('workspace.chooseHeading')} className={className} style={style} data-bridge-sign-up-step="workspace" {...rest}>
				<WorkspaceChooser
					workspaces={choice.workspaces}
					onChoose={async (id) => {
						const current = choiceRef.current;
						if (current) follow(await current.choose(id));
					}}
					messages={messages}
				/>
			</AuthFormWrapper>
		);
	}
	if (codeStep && offeringPasskey && !choosingPassword) {
		return (
			<AuthFormWrapper heading={t('passkey.create')} description={t('signup.passkeyIntro')} className={className} style={style} data-bridge-sign-up-step="passkey" {...rest}>
				{failure ? (
					<Alert variant="error" data-bridge-sign-up-passkey-failed="">
						{failure}
					</Alert>
				) : null}
				<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-sign-up-passkey-create="" onClick={() => void createPasskey()} disabled={loading}>
					{loading ? <Spinner size={16} /> : t('passkey.create')}
				</button>
				<div className="bridge-form-footer">
					{passwordTaken ? (
						<button
							type="button"
							className="bridge-link"
							data-bridge-sign-up-password-instead=""
							onClick={() => {
								setFailure(null);
								setChoosingPassword(true);
							}}
							disabled={loading}
						>
							{t('signup.passwordInstead')}
						</button>
					) : (
						<button type="button" className="bridge-link" data-bridge-sign-up-without-passkey="" onClick={() => void withoutPasskey()} disabled={loading}>
							{t('signup.withoutPasskey')}
						</button>
					)}
				</div>
			</AuthFormWrapper>
		);
	}
	if (codeStep && choosingPassword) {
		return (
			<AuthFormWrapper heading={t('signup.choosePasswordHeading')} description={t('signup.choosePasswordIntro')} className={className} style={style} data-bridge-sign-up-step="password" {...rest}>
				{failure ? <Alert variant="error">{failure}</Alert> : null}
				<form noValidate onSubmit={(event) => void choosePassword(event)}>
					<div className="bridge-form-group">
						<label htmlFor="signup-password">{t('field.password')}</label>
						<PasswordInput
							id="signup-password"
							autoComplete="new-password"
							name="password"
							placeholder={t('rules.minLength', { count: minLength })}
							required
							value={password}
							onChange={(event) => setPassword(event.currentTarget.value)}
							disabled={loading}
							aria-describedby="signup-password-rules"
							aria-invalid={problemOf('password', password) ? 'true' : undefined}
							showLabel={t('action.showPassword')}
							hideLabel={t('action.hidePassword')}
						/>
						<PasswordHint id="signup-password-rules" rules={options?.password} password={password} email={email.trim() || null} problem={problemOf('password', password)} t={t} />
						{passwordStrength && options?.password?.strengthMeter !== false ? <PasswordStrength password={password} rules={options?.password} userInputs={userInputs} t={t} /> : null}
						{confirmLeak ? (
							<button type="button" className="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway="" onClick={() => void sendChosenPassword(true)} disabled={loading}>
								{t('password.leaked.useAnyway')}
							</button>
						) : null}
					</div>
					<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
						{loading ? <Spinner size={16} /> : t('signup.finish')}
					</button>
				</form>
			</AuthFormWrapper>
		);
	}
	if (codeStep) {
		return (
			<EmailCodeScreen
				email={codeStep.email}
				resendIn={codeStep.resendIn}
				verify={verifyCode}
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
				data-bridge-sign-up-step="code"
			/>
		);
	}
	if (sentTo !== null) {
		return (
			<AuthFormWrapper
				heading={t('signup.successHeading')}
				className={className}
				style={style}
				data-bridge-sign-up-step="sent"
				{...rest}
				descriptionSnippet={
					<p className="bridge-step-desc" data-bridge-sign-up-sent="">
						{t('signup.successDescription', { email: sentTo ?? '' })}
					</p>
				}
			>
				{confirmed ? (
					<Alert variant="success" data-bridge-sign-up-confirmed="">
						{t('signup.confirmedElsewhere')}
					</Alert>
				) : null}
			</AuthFormWrapper>
		);
	}
	if (optionsPending) {
		return (
			<AuthFormWrapper heading={heading === undefined ? t('signup.heading') : heading} headingSnippet={headingSnippet} className={className} style={style} data-bridge-sign-up-step="loading" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="" role="status">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	if (closed) {
		return (
			<AuthFormWrapper heading={heading === undefined ? t('signup.heading') : heading} headingSnippet={headingSnippet} className={className} style={style} data-bridge-sign-up-step="closed" {...rest}>
				<Alert variant="info">{t('signup.closed')}</Alert>
				<div className="bridge-form-footer">
					<a href={loginHref ?? `${authBase}/sign-in`} className="bridge-link">
						{t('action.backToSignIn')}
					</a>
				</div>
			</AuthFormWrapper>
		);
	}

	const setOwn = (label: string, value: string) => setOwnValues({ ...ownValuesRef.current, [label]: value });

	return (
		<AuthFormWrapper
			heading={heading === undefined ? t('signup.heading') : heading}
			headingSnippet={headingSnippet}
			logo={showLogo ? (options?.app.logo ?? null) : null}
			className={className}
			style={style}
			data-bridge-sign-up-step="form"
			{...rest}
		>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			<form noValidate onSubmit={(event) => void submit(event)}>
				{!invite ? (
					// People never see this field; Bridge treats a sign-up that fills it in as a script's.
					<div className="bridge-hp-field" aria-hidden="true">
						{/* A name no browser fills in by itself, so a person's autofill never trips it. */}
						<label htmlFor="signup-hp">Leave this empty</label>
						<input id="signup-hp" name="bridge-hp" type="text" tabIndex={-1} autoComplete="off" data-1p-ignore="" data-lpignore="true" value={website} onChange={(event) => setWebsite(event.currentTarget.value)} />
					</div>
				) : null}
				{askFirst || askLast ? (
					<div className="bridge-form-row">
						{askFirst ? (
							<div className="bridge-form-group">
								<label htmlFor="signup-first-name">
									{t('field.firstName')}
									{!invite && asked.firstName !== 'required' ? <>{' '}{optional}</> : null}
								</label>
								<input
									id="signup-first-name"
									name="firstName"
									type="text"
									autoComplete="given-name"
									placeholder={t('placeholder.firstName')}
									required={!invite && asked.firstName === 'required'}
									value={firstName}
									onChange={(event) => setFirstName(event.currentTarget.value)}
									disabled={loading}
									aria-invalid={problemOf('firstName', firstName) ? 'true' : undefined}
									aria-describedby={problemOf('firstName', firstName) ? 'signup-first-name-problem' : undefined}
								/>
								<FieldError id="signup-first-name-problem" field="firstName" message={problemOf('firstName', firstName)} />
							</div>
						) : null}
						{askLast ? (
							<div className="bridge-form-group">
								<label htmlFor="signup-last-name">
									{t('field.lastName')}
									{!invite && asked.lastName !== 'required' ? <>{' '}{optional}</> : null}
								</label>
								<input
									id="signup-last-name"
									name="lastName"
									type="text"
									autoComplete="family-name"
									placeholder={t('placeholder.lastName')}
									required={!invite && asked.lastName === 'required'}
									value={lastName}
									onChange={(event) => setLastName(event.currentTarget.value)}
									disabled={loading}
									aria-invalid={problemOf('lastName', lastName) ? 'true' : undefined}
									aria-describedby={problemOf('lastName', lastName) ? 'signup-last-name-problem' : undefined}
								/>
								<FieldError id="signup-last-name-problem" field="lastName" message={problemOf('lastName', lastName)} />
							</div>
						) : null}
					</div>
				) : null}
				{!invite && asked.username !== 'off' ? (
					<div className="bridge-form-group">
						<label htmlFor="signup-username">
							{t('field.username')}
							{asked.username !== 'required' ? <>{' '}{optional}</> : null}
						</label>
						<input
							id="signup-username"
							name="username"
							type="text"
							autoComplete="username"
							autoCapitalize="none"
							spellCheck={false}
							required={asked.username === 'required'}
							value={username}
							onChange={(event) => setUsername(event.currentTarget.value)}
							disabled={loading}
							aria-invalid={problemOf('username', username) ? 'true' : undefined}
							aria-describedby={problemOf('username', username) ? 'signup-username-problem' : undefined}
							data-bridge-sign-up-field="username"
						/>
						<FieldError id="signup-username-problem" field="username" message={problemOf('username', username)} />
					</div>
				) : null}
				{!invite ? (
					<div className="bridge-form-group">
						<label htmlFor="signup-email">{t('field.email')}</label>
						<input
							id="signup-email"
							name="email"
							type="email"
							autoComplete="email"
							placeholder={t('placeholder.email')}
							required
							value={email}
							onChange={(event) => setEmail(event.currentTarget.value)}
							disabled={loading}
							aria-invalid={problemOf('email', email) ? 'true' : undefined}
							aria-describedby={problemOf('email', email) ? 'signup-email-problem' : undefined}
						/>
						<FieldError id="signup-email-problem" field="email" message={problemOf('email', email)} />
					</div>
				) : null}
				{passwordOffered ? (
					<div className="bridge-form-group">
						<label htmlFor="signup-password">{t('field.password')}</label>
						<PasswordInput
							id="signup-password"
							autoComplete="new-password"
							name="password"
							placeholder={t('rules.minLength', { count: minLength })}
							required
							value={password}
							onChange={(event) => setPassword(event.currentTarget.value)}
							disabled={loading}
							aria-describedby="signup-password-rules"
							aria-invalid={problemOf('password', password) ? 'true' : undefined}
							showLabel={t('action.showPassword')}
							hideLabel={t('action.hidePassword')}
						/>
						<PasswordHint id="signup-password-rules" rules={options?.password} password={password} email={email.trim() || null} problem={problemOf('password', password)} t={t} />
						{passwordStrength && options?.password?.strengthMeter !== false ? <PasswordStrength password={password} rules={options?.password} userInputs={userInputs} t={t} /> : null}
						{confirmLeak ? (
							<button type="button" className="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway="" onClick={() => void send(true)} disabled={loading}>
								{t('password.leaked.useAnyway')}
							</button>
						) : null}
					</div>
				) : null}
				{!invite && asked.phoneNumber !== 'off' ? (
					<div className="bridge-form-group">
						<label htmlFor="signup-phone-number">
							{t('field.phoneNumber')}
							{asked.phoneNumber !== 'required' ? <>{' '}{optional}</> : null}
						</label>
						<input
							id="signup-phone-number"
							name="phoneNumber"
							type="tel"
							autoComplete="tel"
							placeholder={t('placeholder.phoneNumber')}
							required={asked.phoneNumber === 'required'}
							value={phoneNumber}
							onChange={(event) => setPhoneNumber(event.currentTarget.value)}
							disabled={loading}
							aria-invalid={problemOf('phoneNumber', phoneNumber) ? 'true' : undefined}
							aria-describedby={problemOf('phoneNumber', phoneNumber) ? 'signup-phone-number-problem' : undefined}
							data-bridge-sign-up-field="phoneNumber"
						/>
						<FieldError id="signup-phone-number-problem" field="phoneNumber" message={problemOf('phoneNumber', phoneNumber)} />
					</div>
				) : null}
				{!invite
					? (fields?.own ?? []).map((field) => {
							const name = `own-${field.label}`;
							const problem = problemOf(name, ownValues[field.label]);
							const shared = {
								required: field.asked === 'required',
								disabled: loading,
								'aria-invalid': problem ? ('true' as const) : undefined,
								'aria-describedby': problem ? `signup-own-${field.label}-problem` : undefined,
								'data-bridge-sign-up-field': field.label,
							};
							const fieldOptional = field.asked !== 'required' ? <>{' '}{optional}</> : null;
							return (
								<div className="bridge-form-group" key={field.label}>
									{field.type === 'boolean' ? (
										<label className="bridge-checkbox">
											<input type="checkbox" name={name} checked={ownValues[field.label] === 'true'} onChange={(event) => setOwn(field.label, event.currentTarget.checked ? 'true' : 'false')} {...shared} />
											{labelOf(field)}
											{fieldOptional}
										</label>
									) : (
										<>
											<label htmlFor={`signup-own-${field.label}`}>
												{labelOf(field)}
												{fieldOptional}
											</label>
											<input
												id={`signup-own-${field.label}`}
												name={name}
												{...inputOf(field.type)}
												value={ownValues[field.label] ?? ''}
												onChange={(event) => {
													const raw = event.currentTarget.value;
													// Numbers only as typed or pasted (TBP-1085), as bridge-svelte's numbersOnly action keeps them.
													setOwn(field.label, field.type === 'integer' ? wholeNumberOnly(raw, true) : field.type === 'number' ? decimalOnly(raw, true) : raw);
												}}
												{...shared}
											/>
										</>
									)}
									<FieldError id={`signup-own-${field.label}-problem`} field={name} message={problem} />
								</div>
							);
						})
					: null}
				{workspace === 'ask' && !invite ? (
					<div className="bridge-form-group">
						<label htmlFor="signup-workspace">
							{t('field.workspaceName')}
							{' '}
							{optional}
						</label>
						<input id="signup-workspace" name="workspace" type="text" autoComplete="organization" value={workspaceName} onChange={(event) => setWorkspaceName(event.currentTarget.value)} disabled={loading} />
					</div>
				) : null}
				{botCheck !== undefined ? <BotCheck siteKey={botCheck.siteKey} answer={bot} round={botRound} /> : null}
				<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
					{loading ? <Spinner size={16} /> : t('signup.submit')}
				</button>
			</form>
			{!invite && (options?.social ?? []).length > 0 ? (
				<>
					<div className="bridge-divider" data-bridge-sign-up-or="">
						{t('magicLink.or')}
					</div>
					{/* The provider's answer is finished on the sign-in page, which also asks for a workspace or a second step. */}
					<SocialButtons
						providers={options?.social ?? []}
						intent="sign-up"
						returnPage={signInPage()}
						signUp={() => ({ ...planOf(), ...attributionOf(), ...(workspace === 'ask' ? { workspace: workspaceNameRef.current.trim() || true } : workspace ? { workspace: true } : {}) })}
						disabled={loading}
						onError={(message, error) => {
							setFailure(message);
							onError?.(error);
						}}
						messages={messages}
					/>
				</>
			) : null}
			<TermsNotice notice={options?.signUpNotice} appName={options?.app.name} messages={messages} />
			{footer !== undefined && footer !== null ? (
				footer
			) : showLoginLink ? (
				<div className="bridge-form-footer">
					{t('signup.loginPrompt')}{' '}
					<a href={loginHref ?? `${authBase}/sign-in`} className="bridge-link">
						{t('signup.loginLink')}
					</a>
				</div>
			) : null}
		</AuthFormWrapper>
	);
}
