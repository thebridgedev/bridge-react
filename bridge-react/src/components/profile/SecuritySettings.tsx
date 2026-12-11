/**
 * Security settings, the second part of My profile (exported as `ProfileSecuritySettings`): two-step verification (the
 * ready-made `<SecuritySettings>`, TBP-848/869), one Password section (TBP-1141): with no password, "Set a password" by
 * an emailed link; with one, changing it, a link for someone who does not know the current one, and removing it where
 * they may; and passkeys, when the app offers them (`<PasskeyManager>`). Every change wants a recent sign-in: when Bridge
 * says the sign-in is too old, the "confirm it is you" dialog asks for it, then the change goes on. Changing the password
 * also asks for the current one.
 *
 * `extra` is a place for more settings below these. Past "View as" sessions will go there once Bridge offers them:
 * coming later, nothing shows yet.
 */
import { useEffect, useState, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { useTranslator } from '../../react/translator.js';
import { ChangePassword } from '../auth/ChangePassword.js';
import { PasskeyManager } from '../auth/PasskeyManager.js';
import { PasswordRemoval } from '../auth/PasswordRemoval.js';
import { SecuritySettings as TwoStepAndPassword } from '../auth/SecuritySettings.js';
import { Alert } from '../shared/Alert.js';
import { Spinner } from '../shared/Spinner.js';

export interface ProfileSecuritySettingsProps extends HTMLAttributes<HTMLElement> {
	/** The address a password link goes to. */
	email: string;
	/** The language to show in. @default the app's */
	locale?: string | null;
	/** More settings, below the others (past "View as" sessions: coming later). */
	extra?: ReactNode;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
}

export function ProfileSecuritySettings({ email, locale = undefined, extra, onError, messages, className, ...rest }: ProfileSecuritySettingsProps) {
	const t = useTranslator(messages, locale);
	const [methods, setMethods] = useState<readonly string[] | null>(null);
	/** Whether the person has a password (TBP-1075): without one, "Set a password" by an emailed link, not "Change password". Null: not known (an older server), as before. */
	const [passwordSet, setPasswordSet] = useState<boolean | null>(null);
	/** Whether it may be removed now, and why not (TBP-862), for the one Password section (TBP-1141). */
	const [passwordState, setPasswordState] = useState<{ set: boolean; removable: boolean; why?: string } | null>(null);
	/** Said once the password was removed here. */
	const [removed, setRemoved] = useState(false);
	const [sending, setSending] = useState(false);
	const [sent, setSent] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	useEffect(() => {
		let current = true;
		getBridge()
			.signIn.options()
			.then(
				(options) => current && setMethods(options.methods),
				() => current && setMethods([]),
			);
		getBridge()
			.passkeys.passwordState()
			.then(
				(state) => {
					if (!current) return;
					setPasswordSet(state.set);
					setPasswordState(state);
				},
				() => current && setPasswordSet(null),
			);
		return () => {
			current = false;
		};
	}, []);

	function passwordRemoved() {
		setRemoved(true);
		setSent(false);
		setPasswordSet(false);
		setPasswordState((was) => (was === null ? null : { ...was, set: false, removable: false }));
	}

	async function sendPasswordLink() {
		if (sending) return;
		setSending(true);
		setFailure(null);
		try {
			await getBridge().password.forgot(email);
			setSent(true);
		} catch (error) {
			setFailure(errorMessage(error, t));
			onError?.(error);
		} finally {
			setSending(false);
		}
	}

	return (
		<section className={`bridge-profile-section ${className ?? ''}`} data-bridge-profile-security="" {...rest}>
			<h4 className="bridge-profile-section-title">{t('profile.security')}</h4>
			{methods === null ? (
				<Spinner size={16} />
			) : (
				<>
					<div className="bridge-profile-setting" data-bridge-profile-two-step="">
						<h5>{t('security.heading')}</h5>
						<TwoStepAndPassword heading={null} showPassword={false} messages={messages} onError={onError} />
					</div>
					{methods.includes('password') && passwordSet === false ? (
						<div className="bridge-profile-setting" data-bridge-profile-password="none">
							<h5>{t('password.rowHeading')}</h5>
							{removed && !sent ? (
								<Alert variant="success" data-bridge-password-removed="">
									{t('password.removed')}
								</Alert>
							) : null}
							{sent ? (
								<Alert variant="success" data-bridge-profile-password-sent="">
									{t('profile.password.setSent', { email })}
								</Alert>
							) : (
								<>
									<p className="bridge-profile-hint">{t('profile.password.noneText')}</p>
									<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-profile-password-set="" onClick={() => void sendPasswordLink()} disabled={sending}>
										{sending ? <Spinner size={16} /> : null} {t('profile.password.set')}
									</button>
								</>
							)}
							{failure ? <Alert variant="error">{failure}</Alert> : null}
						</div>
					) : methods.includes('password') ? (
						<div className="bridge-profile-setting" data-bridge-profile-password="">
							<h5>{t('password.rowHeading')}</h5>
							<ChangePassword heading={null} messages={messages} onError={onError} />
							{failure ? <Alert variant="error">{failure}</Alert> : null}
							{sent ? (
								<Alert variant="success" data-bridge-profile-password-sent="">
									{t('profile.password.sent', { email })}
								</Alert>
							) : (
								<>
									<p className="bridge-profile-hint">{t('profile.password.forgot')}</p>
									<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-profile-password-send="" onClick={() => void sendPasswordLink()} disabled={sending}>
										{sending ? <Spinner size={16} /> : null} {t('profile.password.send')}
									</button>
								</>
							)}
							{passwordState?.set ? <PasswordRemoval password={passwordState} brief textClass="bridge-profile-hint" messages={messages} locale={locale} onError={onError} onRemoved={passwordRemoved} /> : null}
						</div>
					) : null}
					{methods.includes('passkeys') ? (
						<div className="bridge-profile-setting" data-bridge-passkeys-setting="">
							<PasskeyManager showPassword={false} locale={locale} messages={messages} onError={onError} />
						</div>
					) : null}
				</>
			)}
			{extra}
		</section>
	);
}
