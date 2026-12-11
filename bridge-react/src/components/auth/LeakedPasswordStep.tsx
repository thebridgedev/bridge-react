/**
 * The password the person signed in with appeared in a public data leak.
 *
 * On Warn they are signed in already: they can change it now (Bridge emails a link to set a new one) or go on with "Not
 * now". On Refuse no session was made: the only way on is a new password, through the same link. On an app set to codes
 * (TBP-70) the email holds a code instead: it is typed here, then the new password is chosen here, as on Forgot
 * password. The password itself never leaves Bridge; only a short piece of its hash is checked against the leak list.
 */
import type { EmailCodeStep, PasswordResetToken } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { Spinner } from '../shared/Spinner.js';
import { EmailCodeScreen } from './EmailCodeScreen.js';
import { SetPassword } from './SetPassword.js';

export interface LeakedPasswordStepProps extends HTMLAttributes<HTMLDivElement> {
	/** The address the person signed in with: the link goes there. */
	email: string;
	/** `warn`: signed in, may skip. `refuse`: not signed in, must set a new password. */
	mode: 'warn' | 'refuse';
	/** On Warn: go on without changing it. */
	onNotNow?: () => void;
	/** On an app set to codes: where "Sign in" goes once the new password is set. */
	loginHref?: string;
	messages?: BridgeMessages;
}

export function LeakedPasswordStep({ email, mode, onNotNow, loginHref = undefined, messages, className, style, ...rest }: LeakedPasswordStepProps) {
	const t = useTranslator(messages);
	const [sending, setSending] = useState(false);
	const busy = useRef(false);
	const [sent, setSent] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	/** On an app set to codes: the code screen, then the token to choose the new password with. */
	const [codeStep, setCodeStep] = useState<EmailCodeStep<PasswordResetToken> | null>(null);
	const codeStepRef = useRef<EmailCodeStep<PasswordResetToken> | null>(null);
	codeStepRef.current = codeStep;
	const [resetToken, setResetToken] = useState<string | null>(null);

	async function sendLink() {
		if (busy.current) return;
		busy.current = true;
		setSending(true);
		setFailure(null);
		try {
			const step = await getBridge().password.forgot(email);
			if (step !== undefined) setCodeStep(step);
			else setSent(true);
		} catch (error) {
			setFailure(errorMessage(error, t, 'forgot.error.send'));
		} finally {
			busy.current = false;
			setSending(false);
		}
	}

	if (resetToken !== null) {
		return (
			<SetPassword
				token={resetToken}
				heading={t('forgot.chooseHeading')}
				doneHeading={t('forgot.changedHeading')}
				doneDescription={t('forgot.changedSignIn')}
				loginHref={loginHref}
				className={className}
				style={style}
				messages={messages}
				data-bridge-sign-in-step="leaked-password"
				data-leaked-mode={mode}
				data-bridge-leaked-choose=""
			/>
		);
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
					codeStepRef.current = next;
					setCodeStep(next);
					return next.resendIn;
				}}
				onBack={() => setCodeStep(null)}
				className={className}
				style={style}
				messages={messages}
				data-bridge-sign-in-step="leaked-password"
				data-leaked-mode={mode}
				data-bridge-leaked-code=""
			/>
		);
	}
	return (
		<AuthFormWrapper heading={t('login.leaked.heading')} className={className} style={style} data-bridge-sign-in-step="leaked-password" data-leaked-mode={mode} {...rest}>
			<Alert variant={mode === 'refuse' ? 'error' : 'info'}>{t(mode === 'refuse' ? 'login.leaked.refuse' : 'login.leaked.warn')}</Alert>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			{sent ? (
				<Alert variant="success" data-bridge-leaked-sent="">{t('login.leaked.sent', { email })}</Alert>
			) : (
				<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-leaked-change="" onClick={() => void sendLink()} disabled={sending}>
					{sending ? <Spinner size={16} /> : null} {t('login.leaked.change')}
				</button>
			)}
			{mode === 'warn' ? (
				<div className="bridge-forgot-row">
					<button type="button" className="bridge-link" data-bridge-leaked-not-now="" onClick={() => onNotNow?.()}>
						{sent ? t('invite.continue') : t('login.leaked.notNow')}
					</button>
				</div>
			) : null}
		</AuthFormWrapper>
	);
}
