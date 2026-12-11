/**
 * "Confirm it is you": the dialog an action that wants a recent sign-in opens. `<BridgeBootstrap>` renders it for
 * `confirmItIsYou()` and `withRecheck()`; use it directly to place it yourself.
 *
 * It is a modal over the page the person is on, never a navigation, so a form they were filling stays as it was. It
 * offers only the ways the app offers (`bridge.recheck.methods()`): their password, one of their passkeys, or a link
 * sent to their address, which this dialog waits for. `onconfirm` is called once the session is renewed; `oncancel`
 * when they close it.
 */
import { isBridgeError, type RecheckMethod } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type DialogHTMLAttributes, type FormEvent } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { cx } from '../../react/cx.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { FieldError } from '../shared/FieldError.js';
import { PasswordInput } from '../shared/PasswordInput.js';
import { Spinner } from '../shared/Spinner.js';

export interface RecheckDialogProps extends Omit<DialogHTMLAttributes<HTMLDialogElement>, 'open' | 'onClose' | 'onCancel'> {
	/** Called once the person confirmed it is them. */
	onconfirm?: () => void;
	/** Called when the person closes the dialog without confirming. */
	oncancel?: () => void;
	messages?: BridgeMessages;
}

export function RecheckDialog({ onconfirm, oncancel, messages, className, ...rest }: RecheckDialogProps) {
	const t = useTranslator(messages);
	const dialog = useRef<HTMLDialogElement>(null);
	const [methods, setMethods] = useState<RecheckMethod[] | null>(null);
	const [passkeySupported, setPasskeySupported] = useState(false);
	const [password, setPassword] = useState('');
	const [loading, setLoading] = useState(false);
	const [waiting, setWaiting] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const waitFor = useRef<AbortController | null>(null);
	const finished = useRef(false);
	const busy = useRef(false);

	const passwordOffered = methods?.includes('password') ?? false;
	const passkeyOffered = passkeySupported && (methods?.includes('passkeys') ?? false);
	const linkOffered = methods?.includes('magicLink') ?? false;
	const primaryIs = passwordOffered ? 'password' : passkeyOffered ? 'passkey' : 'link';

	useEffect(() => {
		if (dialog.current && !dialog.current.open) dialog.current.showModal();
	});

	useEffect(() => {
		let current = true;
		const bridge = getBridge();
		bridge.recheck
			.methods()
			.then(async (offered) => {
				const supported = offered.includes('passkeys') && (await bridge.passkeys.supported());
				if (!current) return;
				setPasskeySupported(supported);
				setMethods(offered);
			})
			.catch((error: unknown) => {
				if (!current) return;
				setMethods([]);
				setFailure(errorMessage(error, t));
			});
		return () => {
			current = false;
			waitFor.current?.abort();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	function confirmed() {
		if (finished.current) return;
		finished.current = true;
		onconfirm?.();
	}

	function cancel() {
		if (finished.current) return;
		finished.current = true;
		waitFor.current?.abort();
		oncancel?.();
	}

	function fail(error: unknown) {
		if (isBridgeError(error, 'cancelled')) setNotice(t('recheck.passkeyCancelled'));
		else if (isBridgeError(error, 'not-supported')) setFailure(t('passkey.unsupported'));
		else if (isBridgeError(error) && error.code === 'no_passkey') setFailure(t('recheck.noPasskey'));
		else if (isBridgeError(error, 'wrong-credentials')) setFailure(t('recheck.wrongPassword'));
		else setFailure(errorMessage(error, t));
	}

	/** Runs one way of confirming; `work` answers false when it ended without confirming (the person chose another way). */
	async function attempt(work: () => Promise<boolean | void>) {
		if (busy.current) return;
		busy.current = true;
		setFailure(null);
		setNotice(null);
		setLoading(true);
		try {
			if ((await work()) !== false) confirmed();
		} catch (error) {
			setWaiting(false);
			fail(error);
		} finally {
			busy.current = false;
			setLoading(false);
		}
	}

	// TBP-1085: a missing password is said under the field (never the browser's bubble or a greyed-out button); Enter shows
	// the same pressed and busy state as a click.
	const checks = useFieldChecks();
	const passwordProblem = checks.of('password', password);

	function withPassword(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy.current) return;
		const form = event.currentTarget;
		const typed = fieldValue(form, 'password') ?? password;
		setPassword(typed);
		if (!checks.check(form, { password: typed ? undefined : t('form.passwordMissing') }, { password: typed })) return;
		void attempt(async () => {
			await getBridge().recheck.password(typed);
			setPassword('');
		});
	}

	function withPasskey() {
		void attempt(() => getBridge().recheck.passkey());
	}

	/** Sends the link, then waits here: the page the link opens renews this session, and its tokens reach this tab. */
	function withLink() {
		void attempt(async () => {
			const bridge = getBridge();
			await bridge.recheck.email();
			const stop = new AbortController();
			waitFor.current = stop;
			setWaiting(true);
			try {
				await bridge.recheck.emailOpened({ signal: stop.signal });
			} catch (error) {
				// Choosing another way, or closing the dialog, aborts the wait on purpose: that is not a failure.
				if (stop.signal.aborted && isBridgeError(error, 'cancelled')) return false;
				throw error;
			} finally {
				if (waitFor.current === stop) waitFor.current = null;
			}
		});
	}

	function anotherWay() {
		waitFor.current?.abort();
		setWaiting(false);
	}

	return (
		<dialog
			ref={dialog}
			className={cx('bridge-team-dialog', 'bridge-recheck-dialog', className)}
			data-bridge-recheck-dialog=""
			data-state={waiting ? 'waiting' : methods === null ? 'loading' : 'ready'}
			aria-labelledby="bridge-recheck-dialog-title"
			onCancel={(event) => {
				event.preventDefault();
				cancel();
			}}
			{...rest}
		>
			<div className="bridge-team-dialog-content" data-bridge-auth-form="">
				<h3 id="bridge-recheck-dialog-title" className="bridge-team-dialog-title">{t('recheck.heading')}</h3>
				<p className="bridge-team-dialog-message">{t('recheck.intro')}</p>

				{notice ? <Alert variant="info" data-bridge-recheck-notice="">{notice}</Alert> : null}
				{failure ? <Alert variant="error" data-bridge-recheck-error="">{failure}</Alert> : null}

				{methods === null ? (
					<div className="bridge-auth-settling" data-bridge-auth-settling=""><Spinner size={24} /></div>
				) : waiting ? (
					<>
						<div className="bridge-auth-settling" data-bridge-recheck-waiting="">
							<Spinner size={24} />
							<span>{t('recheck.emailWaiting')}</span>
						</div>
						<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-recheck-another="" onClick={anotherWay}>{t('recheck.anotherWay')}</button>
					</>
				) : (
					<>
						{methods.length === 0 && failure === null ? <Alert variant="error">{t('recheck.noMethods')}</Alert> : null}
						{passwordOffered ? (
							<form noValidate onSubmit={withPassword} data-bridge-recheck-password-form="">
								<div className="bridge-form-group">
									<label htmlFor="recheck-password">{t('field.password')}</label>
									<PasswordInput
										id="recheck-password"
										name="password"
										autoComplete="current-password"
										placeholder={t('placeholder.password')}
										required
										value={password}
										onChange={(event) => setPassword(event.currentTarget.value)}
										disabled={loading}
										aria-invalid={passwordProblem ? 'true' : undefined}
										aria-describedby={passwordProblem ? 'recheck-password-problem' : undefined}
										showLabel={t('action.showPassword')}
										hideLabel={t('action.hidePassword')}
									/>
									<FieldError id="recheck-password-problem" field="password" message={passwordProblem} />
								</div>
								<button type="submit" className="bridge-btn bridge-btn-primary" data-bridge-recheck-submit="" disabled={loading}>
									{loading ? <><Spinner size={16} /> {t('recheck.submitting')}</> : t('recheck.submit')}
								</button>
							</form>
						) : null}
						{passkeyOffered ? (
							<>
								{passwordOffered ? <div className="bridge-divider">{t('magicLink.or')}</div> : null}
								<button type="button" className={`bridge-btn ${primaryIs === 'passkey' ? 'bridge-btn-primary' : 'bridge-btn-secondary'}`} data-bridge-recheck-passkey="" onClick={withPasskey} disabled={loading}>
									{t('recheck.passkey')}
								</button>
							</>
						) : null}
						{linkOffered ? (
							<>
								{passwordOffered || passkeyOffered ? <div className="bridge-divider">{t('magicLink.or')}</div> : null}
								<button type="button" className={`bridge-btn ${primaryIs === 'link' ? 'bridge-btn-primary' : 'bridge-btn-secondary'}`} data-bridge-recheck-email="" onClick={withLink} disabled={loading}>
									{t('recheck.email')}
								</button>
							</>
						) : null}
					</>
				)}

				<div className="bridge-form-footer">
					<button type="button" className="bridge-link" data-bridge-recheck-cancel="" onClick={cancel}>{t('recheck.cancel')}</button>
				</div>
			</div>
		</dialog>
	);
}
