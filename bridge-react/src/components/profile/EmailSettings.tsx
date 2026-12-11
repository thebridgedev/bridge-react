/**
 * The Email part of My profile: the address the person signs in with, and "Change email". A change asks for a recent
 * sign-in when Bridge wants one (the "confirm it is you" dialog), then waits for the link in the current inbox, then the
 * one in the new inbox; the old address works until both are opened. An address that Google or a company's sign-in
 * manages is read-only: "Managed by Google".
 */
import { isBridgeError, type MyLogin } from '@nebulr-group/bridge-auth-core';
import { useEffect, useState, type HTMLAttributes } from 'react';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { cancelEmailChange, loadLogin, newEmailProblem, providerName, startEmailChange } from '../../core/profile.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { FieldError } from '../shared/FieldError.js';
import { Spinner } from '../shared/Spinner.js';

export interface EmailSettingsProps extends Omit<HTMLAttributes<HTMLElement>, 'onChange'> {
	/** The address to show while Bridge cannot change it yet (an issuer that does not offer the change). */
	email?: string;
	/** The language to show in. @default the app's */
	locale?: string | null;
	/** Called after a change was asked for or cancelled, with the login as it is now. */
	onChange?: (login: MyLogin) => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
}

export function EmailSettings({ email = undefined, locale = undefined, onChange, onError, messages, className, ...rest }: EmailSettingsProps) {
	const t = useTranslator(messages, locale);
	const [login, setLogin] = useState<MyLogin | null>(null);
	const [loadFailed, setLoadFailed] = useState<string | null>(null);
	/** False on an issuer that does not offer the change yet: the address shows, read-only, with nothing to press. */
	const [offered, setOffered] = useState(true);
	const [editing, setEditing] = useState(false);
	const [next, setNext] = useState('');
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);

	const managed = offered && login !== null && (login.managedBy !== null || !login.emailChangeable);
	const provider = providerName(login?.managedBy);

	useEffect(() => {
		let current = true;
		loadLogin().then(
			(value) => current && setLogin(value),
			(error: unknown) => {
				if (!current) return;
				if (isBridgeError(error, 'not-offered') && email !== undefined) {
					setOffered(false);
					setLogin({ email, emailChangeable: false, managedBy: null, pendingChange: null });
					return;
				}
				setLoadFailed(errorMessage(error, t));
				onError?.(error);
			},
		);
		return () => {
			current = false;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	function fail(error: unknown) {
		setFailure(isBridgeError(error, 'cancelled') ? null : errorMessage(error, t));
		if (isBridgeError(error, 'managed-by-provider')) setLogin((was) => (was === null ? was : { ...was, emailChangeable: false, managedBy: error.provider }));
		onError?.(error);
	}

	// TBP-1085: what blocks the new address is said under its field (never a greyed-out button); Enter shows the same
	// pressed and busy state as a click.
	const checks = useFieldChecks();
	const nextProblem = checks.of('email', next);

	async function send(form: HTMLFormElement | null = null) {
		if (busy || login === null) return;
		const typed = fieldValue(form, 'email') ?? next;
		setNext(typed);
		const problem = !typed.trim() ? 'missing' : newEmailProblem(login.email, typed);
		// A missing or malformed address is said under the field; the person's own address is refused above, as before.
		const message = problem === 'missing' ? t('form.emailMissing') : problem === 'invalid' ? t('profile.email.invalid') : undefined;
		setFailure(null);
		if (!checks.check(form, { email: message }, { email: typed })) return;
		if (problem === 'same') {
			setFailure(t('profile.email.same'));
			return;
		}
		setBusy(true);
		setFailure(null);
		try {
			const now = await startEmailChange(typed);
			setLogin(now);
			setEditing(false);
			setNext('');
			onChange?.(now);
		} catch (error) {
			fail(error);
		} finally {
			setBusy(false);
		}
	}

	async function cancel() {
		if (busy) return;
		setBusy(true);
		setFailure(null);
		try {
			const now = await cancelEmailChange();
			setLogin(now);
			onChange?.(now);
		} catch (error) {
			fail(error);
		} finally {
			setBusy(false);
		}
	}

	const state = login === null ? 'loading' : !offered ? 'not-offered' : managed ? 'managed' : login.pendingChange ? `pending-${login.pendingChange.stage}` : editing ? 'editing' : 'ready';
	return (
		<section className={`bridge-profile-section ${className ?? ''}`} data-bridge-profile-email={state} {...rest}>
			<h4 className="bridge-profile-section-title">{t('profile.email.heading')}</h4>
			{login === null ? (
				loadFailed ? (
					<Alert variant="error">{loadFailed}</Alert>
				) : (
					<Spinner size={16} />
				)
			) : (
				<>
					<div className="bridge-team-form-group">
						<label htmlFor="bridge-profile-email">{t('field.email')}</label>
						<input id="bridge-profile-email" type="email" value={login.email} readOnly data-bridge-profile-email-current="" />
					</div>
					{failure ? (
						<Alert variant="error" data-bridge-profile-email-error="">
							{failure}
						</Alert>
					) : null}

					{!offered ? null : managed ? (
						<p className="bridge-profile-managed" data-bridge-profile-email-managed="">
							<strong>{t('profile.email.managed', { provider })}</strong> <span className="bridge-profile-hint">{t('profile.email.managedHint', { provider })}</span>
						</p>
					) : login.pendingChange ? (
						<>
							<Alert variant="info" data-bridge-profile-email-pending={login.pendingChange.stage}>
								{login.pendingChange.stage === 'current' ? t('profile.email.checkCurrent', { email: login.email }) : t('profile.email.checkNew', { email: login.pendingChange.newEmail })}{' '}
								{t('profile.email.keepsWorking', { email: login.email })}
							</Alert>
							<div className="bridge-team-form-actions">
								<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-profile-email-cancel-change="" onClick={() => void cancel()} disabled={busy}>
									{t('profile.email.cancelChange')}
								</button>
							</div>
						</>
					) : editing ? (
						<form
							className="bridge-team-form"
							noValidate
							onSubmit={(event) => {
								event.preventDefault();
								void send(event.currentTarget);
							}}
						>
							<div className="bridge-team-form-group">
								<label htmlFor="bridge-profile-email-new">{t('profile.email.new')}</label>
								<input
									id="bridge-profile-email-new"
									name="email"
									type="email"
									autoComplete="email"
									value={next}
									onChange={(event) => setNext(event.currentTarget.value)}
									disabled={busy}
									aria-invalid={nextProblem ? 'true' : undefined}
									aria-describedby={nextProblem ? 'bridge-profile-email-new-problem' : undefined}
									data-bridge-profile-email-new=""
								/>
								<FieldError id="bridge-profile-email-new-problem" field="email" message={nextProblem} />
							</div>
							<div className="bridge-team-form-actions bridge-profile-actions">
								<button type="submit" className="bridge-btn bridge-btn-primary" data-bridge-profile-email-send="" disabled={busy}>
									{busy ? <Spinner size={16} /> : null} {t('profile.email.send')}
								</button>
								<button
									type="button"
									className="bridge-btn bridge-btn-secondary"
									data-bridge-profile-email-cancel=""
									onClick={() => {
										setEditing(false);
										setNext('');
										setFailure(null);
										checks.clear();
									}}
									disabled={busy}
								>
									{t('profile.email.cancel')}
								</button>
							</div>
						</form>
					) : (
						<div className="bridge-team-form-actions">
							<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-profile-email-change="" onClick={() => setEditing(true)}>
								{t('profile.email.change')}
							</button>
						</div>
					)}
				</>
			)}
		</section>
	);
}
