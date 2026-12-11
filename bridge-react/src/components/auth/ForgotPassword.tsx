/**
 * Asks for a reset link. Bridge answers the same whether or not the address has an account, so the page always says the
 * email is on its way. On an app set to codes it asks for a code instead: the code screen, then "Choose a new password"
 * with the app's checklist, then "Password changed" with a way to sign in. A code reset never signs anyone in.
 */
import { useConfig } from '../../react/hooks.js';
import { emailConfirmationOf, type EmailCodeStep, type PasswordResetToken, type SignInOptions } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { takeCarriedEmail } from '../../core/carry.js';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue, looksLikeEmail } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { FieldError } from '../shared/FieldError.js';
import { Spinner } from '../shared/Spinner.js';
import { EmailCodeScreen } from './EmailCodeScreen.js';
import { SetPassword } from './SetPassword.js';

export interface ForgotPasswordProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
	heading?: string | null;
	headingSnippet?: ReactNode;
	description?: string | null;
	loginHref?: string;
	onSent?: (email: string) => void;
	/** On an app set to codes: called once the new password is set. */
	onDone?: () => void;
	messages?: BridgeMessages;
	/**
	 * Draws the form for these sign-in options (as `signIn.options()` answers them) and asks Bridge for nothing: no
	 * options, no passkey wait, no provider return. A picture of the form, such as a dashboard's preview of the sign-in
	 * page; put it where nobody can use it (`inert`). @default none: the form asks Bridge for the app's options
	 */
	preview?: SignInOptions;
	[data: `data-${string}`]: unknown;
}

export function ForgotPassword({ heading = undefined, headingSnippet, description = undefined, loginHref = undefined, onSent, onDone, messages, preview = undefined, ...rest }: ForgotPasswordProps) {
	const t = useTranslator(messages);
	const authBase = useConfig()?.authBase ?? '/auth';

	const [email, setEmail] = useState('');
	const [loading, setLoading] = useState(false);
	const busy = useRef(false);
	const [sent, setSent] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	/** On an app set to codes: the code screen, then the token to choose a new password with. */
	const [codes, setCodes] = useState(preview === undefined ? false : emailConfirmationOf(preview) === 'code');
	/** An app whose people sign in with a username: asked for it here too; the code still goes to the email. */
	const [byUsername, setByUsername] = useState(preview === undefined ? false : preview.signInWith === 'username');
	/** Until the app's options are read (or could not be): the form is not drawn with a guessed button ("Send reset link" on an
	    app set to codes) for a moment (TBP-1083). A preview has its options from the start. */
	const [optionsPending, setOptionsPending] = useState(preview === undefined);
	const [codeStep, setCodeStepState] = useState<EmailCodeStep<PasswordResetToken> | null>(null);
	const codeStepRef = useRef<EmailCodeStep<PasswordResetToken> | null>(null);
	const setCodeStep = (next: EmailCodeStep<PasswordResetToken> | null) => {
		codeStepRef.current = next;
		setCodeStepState(next);
	};
	const [resetToken, setResetToken] = useState<string | null>(null);

	useMountOnce(() => {
		// A preview (TBP-1083): the given options, and nothing asked.
		if (preview !== undefined) return;
		// The address typed on the sign-in screen, when the person came from there: shown, and still theirs to change.
		const carried = takeCarriedEmail();
		if (carried !== '') setEmail(carried);
		getBridge()
			.signIn.options()
			.then((found) => {
				setCodes(emailConfirmationOf(found) === 'code');
				setByUsername(found.signInWith === 'username');
			})
			.catch(() => undefined)
			.finally(() => setOptionsPending(false));
	});

	const checks = useFieldChecks();
	const emailProblem = checks.of('email', email);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy.current) return;
		// Our own check, under the field (TBP-1085): what the field holds now, also when the browser filled it in (TBP-1103).
		const form = event.currentTarget;
		const typed = fieldValue(form, 'email') ?? email;
		setEmail(typed);
		const missing = !typed.trim() ? t(byUsername ? 'form.usernameMissing' : 'form.emailMissing') : !byUsername && !looksLikeEmail(typed) ? t('profile.email.invalid') : undefined;
		if (!checks.check(form, { email: missing }, { email: typed })) return;
		setFailure(null);
		busy.current = true;
		setLoading(true);
		try {
			const step = await getBridge().password.forgot(typed.trim(), { username: byUsername });
			if (step !== undefined) setCodeStep(step);
			else setSent(true);
			onSent?.(typed.trim());
		} catch (error) {
			setFailure(errorMessage(error, t, 'forgot.error.send'));
		} finally {
			busy.current = false;
			setLoading(false);
		}
	}

	if (resetToken !== null) {
		return <SetPassword token={resetToken} heading={t('forgot.chooseHeading')} doneHeading={t('forgot.changedHeading')} doneDescription={t('forgot.changedSignIn')} loginHref={loginHref} onDone={onDone} className={rest.className} style={rest.style} messages={messages} data-bridge-forgot-password="choose" />;
	}
	if (codeStep !== null) {
		return (
			<EmailCodeScreen
				email={codeStep.email}
				resendIn={codeStep.resendIn}
				verify={async (code) => {
					const step = codeStepRef.current;
					if (step === null) return;
					setResetToken((await step.verify(code)).token);
				}}
				resend={async () => {
					const step = codeStepRef.current;
					if (step === null) return 60;
					const next = await step.resend();
					setCodeStep(next);
					return next.resendIn;
				}}
				onBack={() => setCodeStep(null)}
				className={rest.className}
				style={rest.style}
				messages={messages}
				data-bridge-forgot-password="code"
			/>
		);
	}
	if (optionsPending) {
		return (
			<AuthFormWrapper heading={heading === undefined ? t('forgot.headingRequest') : heading} headingSnippet={headingSnippet} data-bridge-forgot-password="loading" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="" role="status">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper
			heading={sent ? null : heading === undefined ? t('forgot.headingRequest') : heading}
			headingSnippet={sent ? undefined : headingSnippet}
			description={sent ? null : description === undefined ? (codes ? t('forgot.codeDescription') : t('forgot.description')) : description}
			data-bridge-forgot-password={sent ? 'sent' : 'form'}
			{...rest}
		>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			{sent ? (
				<Alert variant="success">{t('forgot.emailSent')}</Alert>
			) : (
				<form noValidate onSubmit={(event) => void submit(event)}>
					<div className="bridge-form-group">
						{byUsername ? (
							<>
								<label htmlFor="forgot-email">{t('field.username')}</label>
								<input id="forgot-email" name="email" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(event) => setEmail(event.currentTarget.value)} disabled={loading} aria-invalid={emailProblem ? 'true' : undefined} aria-describedby={emailProblem ? 'forgot-email-problem' : undefined} data-bridge-forgot-username="" />
							</>
						) : (
							<>
								<label htmlFor="forgot-email">{t('field.email')}</label>
								<input id="forgot-email" name="email" type="email" autoComplete="email" placeholder={t('placeholder.email')} required value={email} onChange={(event) => setEmail(event.currentTarget.value)} disabled={loading} aria-invalid={emailProblem ? 'true' : undefined} aria-describedby={emailProblem ? 'forgot-email-problem' : undefined} />
							</>
						)}
						<FieldError id="forgot-email-problem" field="email" message={emailProblem} />
					</div>
					<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
						{loading ? <Spinner size={16} /> : codes ? t('forgot.sendCode') : t('forgot.submit')}
					</button>
				</form>
			)}
			<div className="bridge-form-footer">
				<a href={loginHref ?? `${authBase}/sign-in`} className="bridge-link">{t('action.backToSignIn')}</a>
			</div>
		</AuthFormWrapper>
	);
}
