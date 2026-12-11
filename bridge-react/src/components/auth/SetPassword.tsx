/**
 * Sets a new password from a reset link. It signs nobody in and ends every session of the account, so the page goes on
 * to sign-in. A password from a public data leak is refused, or on Warn taken once the person confirms; a meter shows
 * how strong the new one is.
 */
import { useConfig } from '../../react/hooks.js';
import { isBridgeError, type PasswordRules } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { previewLink } from '../../core/link-preview.js';
import { passwordHintOf } from '../../core/password-hint.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { FieldError } from '../shared/FieldError.js';
import { NoReferrer } from '../shared/NoReferrer.js';
import { PasswordHint } from '../shared/PasswordHint.js';
import { PasswordInput } from '../shared/PasswordInput.js';
import { PasswordStrength } from '../shared/PasswordStrength.js';
import { Spinner } from '../shared/Spinner.js';
import { takeEmailLink } from './email-link.js';
import { LinkGone } from './LinkGone.js';

export interface SetPasswordProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
	/** The reset link's token. @default read from the page's address */
	token?: string;
	heading?: string | null;
	headingSnippet?: ReactNode;
	loginHref?: string;
	/** The heading and line once the password is set. @default "Password set" and "Your password is set. Sign in with your new password." */
	doneHeading?: string;
	doneDescription?: string;
	onDone?: () => void;
	/**
	 * Whether the password strength meter shows under the new password (TBP-1086). Default true; the app's own setting
	 * (Bridge's `passwordStrength`, sent as `password.strengthMeter`) can hide it too. Leave it out with `false`, or place
	 * the PasswordStrength component yourself.
	 */
	passwordStrength?: boolean;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function SetPassword({ token = undefined, heading = undefined, headingSnippet, loginHref = undefined, doneHeading = undefined, doneDescription = undefined, onDone, passwordStrength = true, messages, ...rest }: SetPasswordProps) {
	const t = useTranslator(messages);
	const authBase = useConfig()?.authBase ?? '/auth';

	const [linkToken, setLinkToken] = useState<string | null>(null);
	const [checked, setChecked] = useState(false);
	const [password, setPassword] = useState('');
	const [confirm, setConfirm] = useState('');
	const [rules, setRules] = useState<PasswordRules | null>(null);
	/** The app's minimum password length, for the new-password hint (TBP-1042). */
	const minLength = rules?.minLength ?? 8;
	const [loading, setLoading] = useState(false);
	const busy = useRef(false);
	const [done, setDone] = useState(false);
	/** What the reset handed back to add one passkey on this browser (TBP-536), and how that went. */
	const [afterReset, setAfterReset] = useState<{ readonly pass: string; readonly verifier: string } | null>(null);
	const [passkey, setPasskey] = useState<'offer' | 'working' | 'made' | 'failed' | null>(null);
	const [failure, setFailure] = useState<string | null>(null);
	/** The password Bridge said is in a public leak, on Warn: the person may use it anyway. */
	const [leakedFor, setLeakedFor] = useState<string | null>(null);
	/** The link was used already or has expired: told on opening, before a new password is typed for nothing. */
	const [gone, setGone] = useState<'used' | 'expired' | null>(null);

	useMountOnce(() => {
		const found = token ?? takeEmailLink('reset-password');
		setLinkToken(found);
		setChecked(true);
		// The page's one button is the only thing that uses the link: looking at it first spends nothing.
		if (found !== null) void previewLink(found).then((state) => setGone(state === 'open' ? null : state));
		getBridge()
			.signIn.options()
			.then((options) => setRules(options.password ?? null))
			.catch(() => undefined);
	});

	/** One passkey on this browser, with what the reset handed back; signs nobody in. Never stops the way to sign-in. */
	async function addPasskey() {
		if (afterReset === null) return;
		setPasskey('working');
		try {
			await getBridge().passkeys.addAfterReset(afterReset);
			setPasskey('made');
		} catch {
			setPasskey('failed');
		}
		setAfterReset(null);
	}

	// TBP-1085: each field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
	const checks = useFieldChecks();
	const passwordProblem = checks.of('password', password);
	const confirmProblem = checks.of('confirm', confirm);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy.current || !checked) return;
		const form = event.currentTarget;
		const typed = fieldValue(form, 'password') ?? password;
		const again = fieldValue(form, 'confirm') ?? confirm;
		setPassword(typed);
		setConfirm(again);
		const hint = passwordHintOf(rules, typed);
		const found = {
			password: !typed ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined,
			confirm: !again ? t('form.confirmMissing') : typed && again !== typed ? t('forgot.error.mismatch') : undefined,
		};
		if (!checks.check(form, found, { password: typed, confirm: again })) return;
		await send(false, typed);
	}

	async function send(acceptLeaked: boolean, typed: string = password) {
		if (busy.current || linkToken === null) return;
		setFailure(null);
		busy.current = true;
		setLoading(true);
		try {
			const answered = await getBridge().password.set(linkToken, typed, acceptLeaked ? { acceptLeaked: true } : {});
			const handed = answered?.afterReset ?? null;
			setAfterReset(handed);
			setPasskey(handed !== null && getBridge().passkeys.supported !== undefined && (await getBridge().passkeys.supported()) ? 'offer' : null);
			setDone(true);
			onDone?.();
		} catch (error) {
			setLeakedFor(isBridgeError(error, 'password-leaked') && error.leakedPasswords === 'warn' && !acceptLeaked ? typed : null);
			// Bridge's answer about the password (its rules, a leaked password): under the password field (TBP-1085).
			if (isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules')) checks.add('password', errorMessage(error, t, 'forgot.error.update'), typed);
			else setFailure(errorMessage(error, t, 'forgot.error.update'));
		} finally {
			busy.current = false;
			setLoading(false);
		}
	}

	let body: ReactNode;
	if (gone !== null) {
		body = <LinkGone heading={t('forgot.headingSet')} headingSnippet={headingSnippet} state={gone} href={`${authBase}/forgot-password`} messages={messages} data-bridge-set-password={gone} {...rest} />;
	} else if (done && passkey === 'offer' && afterReset !== null) {
		body = (
			<AuthFormWrapper heading={t('forgot.successHeading')} description={t('passkey.afterReset')} data-bridge-set-password="passkey-offer" {...rest}>
				<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-passkey-offer-create="" onClick={() => void addPasskey()}>{t('passkey.create')}</button>
				<div className="bridge-form-footer">
					<button type="button" className="bridge-link" data-bridge-passkey-offer-later="" onClick={() => setPasskey(null)}>{t('passkey.offerLater')}</button>
				</div>
			</AuthFormWrapper>
		);
	} else if (done) {
		body = (
			<AuthFormWrapper heading={doneHeading ?? t('forgot.successHeading')} description={doneDescription ?? t('forgot.setDone')} data-bridge-set-password="done" {...rest}>
				{passkey === 'made' ? <Alert variant="success">{t('passkey.offerDone')}</Alert> : null}
				{passkey === 'failed' ? <Alert variant="info">{t('passkey.offerFailed')}</Alert> : null}
				<a href={loginHref ?? `${authBase}/sign-in`} className="bridge-btn bridge-btn-primary">{t('login.submit')}</a>
			</AuthFormWrapper>
		);
	} else if (checked && linkToken === null) {
		body = (
			<AuthFormWrapper heading={t('forgot.headingSet')} data-bridge-set-password="missing" {...rest}>
				<Alert variant="error">{t('verify.missingLink')}</Alert>
				<div className="bridge-form-footer">
					<a href={`${authBase}/forgot-password`} className="bridge-link">{t('login.forgotPassword')}</a>
				</div>
			</AuthFormWrapper>
		);
	} else {
		body = (
			<AuthFormWrapper heading={heading === undefined ? t('forgot.headingSet') : heading} headingSnippet={headingSnippet} data-bridge-set-password="form" {...rest}>
				{failure ? <Alert variant="error">{failure}</Alert> : null}
				<form noValidate onSubmit={(event) => void submit(event)}>
					<div className="bridge-form-group">
						<label htmlFor="set-password">{t('field.newPassword')}</label>
						<PasswordInput
							id="set-password"
							name="password"
							autoComplete="new-password"
							placeholder={t('rules.minLength', { count: minLength })}
							required
							value={password}
							onChange={(event) => setPassword(event.currentTarget.value)}
							disabled={loading || !checked}
							aria-describedby="set-password-rules"
							aria-invalid={passwordProblem ? 'true' : undefined}
							showLabel={t('action.showPassword')}
							hideLabel={t('action.hidePassword')}
						/>
						<PasswordHint id="set-password-rules" rules={rules} password={password} problem={passwordProblem} t={t} />
						{passwordStrength && rules?.strengthMeter !== false ? <PasswordStrength password={password} rules={rules ?? undefined} t={t} /> : null}
						{leakedFor !== null && leakedFor === password ? (
							<button type="button" className="bridge-btn bridge-btn-secondary bridge-leaked-confirm" data-bridge-leaked-use-anyway="" onClick={() => void send(true)} disabled={loading}>
								{t('password.leaked.useAnyway')}
							</button>
						) : null}
					</div>
					<div className="bridge-form-group">
						<label htmlFor="set-password-confirm">{t('field.confirmPassword')}</label>
						<PasswordInput
							id="set-password-confirm"
							name="confirm"
							autoComplete="new-password"
							placeholder={t('placeholder.confirmPassword')}
							required
							value={confirm}
							onChange={(event) => setConfirm(event.currentTarget.value)}
							disabled={loading || !checked}
							aria-invalid={confirmProblem ? 'true' : undefined}
							aria-describedby={confirmProblem ? 'set-password-confirm-problem' : undefined}
							showLabel={t('action.showPassword')}
							hideLabel={t('action.hidePassword')}
						/>
						<FieldError id="set-password-confirm-problem" field="confirm" message={confirmProblem} />
					</div>
					<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading || !checked}>
						{loading ? <Spinner size={16} /> : t('forgot.setSubmit')}
					</button>
				</form>
				<div className="bridge-form-footer">
					<a href={loginHref ?? `${authBase}/sign-in`} className="bridge-link">{t('action.backToSignIn')}</a>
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
