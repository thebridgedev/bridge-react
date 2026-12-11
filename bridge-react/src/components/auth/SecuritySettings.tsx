/**
 * The signed-in person's Security settings: two-step verification (whether it is on, the ways set up and which is used
 * first, adding an authenticator app with a QR code drawn in the page or a phone, removing one, turning it on for
 * themselves, new recovery codes, forgetting remembered devices; an authenticator app is the strongest choice) and
 * changing the password. Every change needs a recent sign-in: the person is asked to confirm it is them (the recheck
 * dialog), then the change goes on.
 */
import { isBridgeError, type SecondStepMethod, type SecurityStatus } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type FormEvent, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import { codeErrorMessage } from '../../core/code-errors.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { withRecheck } from '../../core/recheck.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { CodeInput } from '../shared/CodeInput.js';
import { FieldError } from '../shared/FieldError.js';
import { PhoneInput } from '../shared/PhoneInput.js';
import { QrCode } from '../shared/QrCode.js';
import { RecoveryCodes } from '../shared/RecoveryCodes.js';
import { Spinner } from '../shared/Spinner.js';
import { ChangePassword } from './ChangePassword.js';

export interface SecuritySettingsProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onChange' | 'onError'> {
	/** Heading above two-step verification. @default "Two-step verification"; `null` for none */
	heading?: string | null;
	/** Show "Change password" under it. @default when the app takes passwords and the person has one */
	showPassword?: boolean;
	onChange?: (status: SecurityStatus) => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

type Adding = { kind: 'totp'; secret: string; uri: string } | { kind: 'phone'; sent: boolean; phone: string } | null;

const WAY_KEYS = { totp: 'secondStep.way.totp', email: 'secondStep.way.email', sms: 'secondStep.way.sms' } as const;

export function SecuritySettings({ heading = undefined, showPassword = undefined, onChange, onError, messages, className, ...rest }: SecuritySettingsProps) {
	const t = useTranslator(messages);

	const [status, setStatus] = useState<SecurityStatus | null>(null);
	const [offered, setOffered] = useState(true);
	const [passwords, setPasswords] = useState(false);
	const [busy, setBusyState] = useState(false);
	const busyRef = useRef(false);
	const setBusy = (next: boolean) => {
		busyRef.current = next;
		setBusyState(next);
	};
	const [failure, setFailure] = useState<string | null>(null);
	/** A wrong or expired code while adding a way: said under the code boxes, not at the top (TBP-1142). */
	const [codeFailure, setCodeFailure] = useState<string | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	/** What is being added now: the authenticator app (its QR code and key), or a phone (its number, then its code). */
	const [adding, setAddingState] = useState<Adding>(null);
	const addingRef = useRef<Adding>(null);
	const setAdding = (next: Adding) => {
		addingRef.current = next;
		setAddingState(next);
	};
	const [phone, setPhone] = useState('');
	/** True while the phone field holds a number that cannot exist for its country. */
	const [phoneInvalid, setPhoneInvalid] = useState(false);
	const [code, setCodeState] = useState('');
	const codeRef = useRef('');
	const setCode = (next: string) => {
		codeRef.current = next;
		setCodeState(next);
	};
	/** Recovery codes to show once. */
	const [codes, setCodes] = useState<readonly string[] | null>(null);

	const has = (method: SecondStepMethod) => status?.methods.some((each) => each.method === method) === true;

	function fail(error: unknown) {
		if (isBridgeError(error, 'cancelled')) return;
		if (isBridgeError(error) && error.code === 'set_up_first') setFailure(t('security.setUpFirst'));
		// TBP-1143: the last way, where two-step verification is required, stays; the reason, plainly.
		else if (isBridgeError(error) && error.code === 'second_step_required') setFailure(t('security.requiredHere'));
		else if (isBridgeError(error) && (error.code === 'wrong_code' || error.code === 'code_expired')) {
			if (addingRef.current !== null) setCodeFailure(codeErrorMessage(error, t));
			else setFailure(codeErrorMessage(error, t));
		} else setFailure(errorMessage(error, t));
		onError?.(error);
	}

	function changed(next: SecurityStatus) {
		setStatus(next);
		onChange?.(next);
	}

	async function act(action: () => Promise<void>) {
		if (busyRef.current) return;
		setBusy(true);
		setFailure(null);
		setCodeFailure(null);
		setNotice(null);
		try {
			await action();
		} catch (error) {
			fail(error);
		} finally {
			setBusy(false);
		}
	}

	useMountOnce(async () => {
		const bridge = getBridge();
		// Change password only for someone who has one (TBP-1075): a person who signs in with a passkey, by email or a provider has
		// nothing to type as "Current password". An older server, with no answer about the password: as before.
		Promise.all([bridge.signIn.options(), bridge.passkeys.passwordState().catch(() => null)])
			.then(([found, state]) => setPasswords(found.methods.includes('password') && state?.set !== false))
			.catch(() => undefined);
		try {
			if (!bridge.security.offered()) {
				setOffered(false);
				return;
			}
			setStatus(await bridge.security.status());
		} catch (error) {
			fail(error);
		}
	});

	const startTotp = () =>
		act(async () => {
			const started = await withRecheck(() => getBridge().security.totp.start());
			setCode('');
			setAdding({ kind: 'totp', secret: started.secret, uri: started.uri });
		});

	// TBP-1085: each form says under its field what blocks it (never the browser's bubble, never a greyed-out button), and
	// Enter shows the same pressed and busy state as a click.
	const checks = useFieldChecks();
	const codeProblem = checks.of('code', code);
	const phoneProblem = checks.of('phone', phone);
	/** The phone's Add button shows the busy state only while it is the one sending (TBP-1085). */
	const [phoneSending, setPhoneSending] = useState(false);

	const sendPhone = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (busyRef.current) return;
		// An empty field, or a number that cannot exist for the chosen country, is caught here, before any code is sent.
		const problem = !phone.trim() ? t('form.phoneMissing') : phoneInvalid ? t('phone.invalid') : undefined;
		if (!checks.check(event.currentTarget, { phone: problem }, { phone })) return;
		setPhoneSending(true);
		void act(async () => {
			const sent = await withRecheck(() => getBridge().security.sms.start(phone.trim()));
			setCode('');
			setAdding({ kind: 'phone', sent: sent.sent, phone: sent.phone });
		}).finally(() => setPhoneSending(false));
	};

	const confirm = (event?: FormEvent<HTMLFormElement>) => {
		event?.preventDefault();
		const now = addingRef.current;
		if (now === null || busyRef.current) return;
		const typed = codeRef.current;
		if (!checks.check(event?.currentTarget ?? null, { code: typed.length === 6 ? undefined : t('form.anyCodeMissing') }, { code: typed })) return;
		const kind = now.kind;
		void act(async () => {
			const security = getBridge().security;
			const added = await withRecheck(() => (kind === 'totp' ? security.totp.confirm(typed) : security.sms.confirm(typed)));
			setAdding(null);
			setPhone('');
			setCode('');
			changed(added);
			if (added.recoveryCodes !== undefined) setCodes(added.recoveryCodes);
		});
	};

	const useFirst = (method: SecondStepMethod) => act(async () => changed(await withRecheck(() => getBridge().security.change({ first: method }))));
	const turn = (on: boolean) => act(async () => changed(await withRecheck(() => getBridge().security.change({ on }))));
	const remove = (method: 'totp' | 'sms') => act(async () => changed(await withRecheck(() => getBridge().security.remove(method))));
	const renew = () =>
		act(async () => {
			setCodes(await withRecheck(() => getBridge().security.newRecoveryCodes()));
			changed(await getBridge().security.status());
		});
	const forget = () =>
		act(async () => {
			await withRecheck(() => getBridge().security.forgetDevices());
			setNotice(t('security.devicesForgotten'));
			changed(await getBridge().security.status());
		});

	const cancelAdding = () => {
		setAdding(null);
		setCodeFailure(null);
	};

	function body() {
		if (!offered) return <p data-bridge-security-unavailable="">{t('security.notAvailable')}</p>;
		if (status === null) return <Spinner size={16} />;
		if (!status.available) return <p data-bridge-security-unavailable="">{t('security.notAvailable')}</p>;
		if (codes !== null) {
			return (
				<>
					<h4>{t('recovery.heading')}</h4>
					<RecoveryCodes codes={codes} t={t} onDone={() => setCodes(null)} doneLabel={t('action.done')} />
				</>
			);
		}
		// TBP-999: the status and its switch on one row, as the dashboard's settings put a setting and its control.
		// TBP-1143: adding the first way turns it on and removing the last turns it off, so there is no separate switch while
		// a way is set up. The switch stays only to stop email codes (nothing to remove), and to turn it on for a way set up
		// before adding turned it on.
		const noWay = !status.on && !status.setUp;
		const switchable = status.requiredIn !== 'all' && (status.self ? !status.setUp : status.setUp);
		// TBP-1164: the emailed code is the address's, not a way the person set up: beside an app or a phone it is a line,
		// never a listed way with "Used first".
		const emailFallback = status.on && status.allowed.includes('email') && !has('email') && status.methods.length > 0;
		const codeForm = (prefix: 'security-totp-code' | 'security-sms-code', label: string) => (
			<form noValidate onSubmit={confirm}>
				<CodeInput id={prefix} name="code" label={label} value={code} onValueChange={setCode} disabled={busy} invalid={codeProblem !== null || codeFailure !== null} describedBy={codeProblem || codeFailure ? `${prefix}-problem` : undefined} error={codeFailure} onComplete={() => confirm()} />
				<FieldError id={`${prefix}-problem`} field="code" message={codeProblem ?? codeFailure} data-bridge-security-code-error={codeFailure ? '' : undefined} />
				<button type="submit" className="bridge-btn bridge-btn-primary" disabled={busy}>
					{busy ? <Spinner size={16} /> : null} {t('security.confirm')}
				</button>{' '}
				<button type="button" className="bridge-btn bridge-btn-secondary" onClick={cancelAdding} disabled={busy}>
					{t('security.cancel')}
				</button>
			</form>
		);
		return (
			<>
				<div className="bridge-security-row bridge-security-status-row">
					<p data-bridge-security-status={status.on ? 'on' : 'off'}>
						{status.on ? t('security.statusOn') : noWay ? t('security.statusOffAddWay') : t('security.statusOff')}
						{status.requiredIn === 'all' ? <span className="bridge-security-meta"> {t('security.required')}</span> : null}
					</p>
					{switchable ? (
						<button type="button" className={`bridge-btn ${status.self ? 'bridge-btn-secondary' : 'bridge-btn-primary'}`} data-bridge-security-turn={status.self ? 'off' : 'on'} onClick={() => void turn(!status.self)} disabled={busy}>
							{status.self ? t('security.turnOff') : t('security.turnOn')}
						</button>
					) : null}
				</div>
				<p className="bridge-security-meta" data-bridge-security-strongest="">{t('security.strongest')}</p>

				<ul className="bridge-security-ways" hidden={noWay}>
					{(noWay ? [] : status.methods).map((way) => (
						<li key={way.method} data-bridge-security-way={way.method}>
							<div>
								<strong>{t(WAY_KEYS[way.method])}</strong>
								{way.phone ? <div className="bridge-security-meta">{way.phone}</div> : null}
								{way.email ? <div className="bridge-security-meta">{way.email}</div> : null}
							</div>
							{way.first ? (
								<span className="bridge-security-badge" data-bridge-security-first="">{t('security.first')}</span>
							) : (
								<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-security-use-first={way.method} onClick={() => void useFirst(way.method)} disabled={busy}>
									{t('security.useFirst')}
								</button>
							)}
							{way.method !== 'email' ? (
								<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-security-remove={way.method} onClick={() => void remove(way.method as 'totp' | 'sms')} disabled={busy}>
									{t('security.remove')}
								</button>
							) : null}
						</li>
					))}
				</ul>
				{emailFallback ? <p className="bridge-security-meta" data-bridge-security-email-fallback="">{t('security.emailFallback')}</p> : null}

				{adding?.kind === 'totp' ? (
					<div className="bridge-security-add" data-bridge-security-adding="totp">
						<p className="bridge-step-desc">{t('secondStep.scanIntro')}</p>
						<QrCode value={adding.uri} label={t('secondStep.qrLabel')} />
						<span className="bridge-security-meta">{t('secondStep.keyLabel')}</span>
						<code className="bridge-totp-key" data-bridge-totp-key="">{adding.secret}</code>
						{codeForm('security-totp-code', t('field.authenticatorCode'))}
					</div>
				) : adding?.kind === 'phone' ? (
					<div className="bridge-security-add" data-bridge-security-adding="phone">
						<p className="bridge-step-desc">{adding.sent ? t('secondStep.codeSent', { phone: adding.phone }) : t('secondStep.notSent')}</p>
						{codeForm('security-sms-code', t('field.code'))}
					</div>
				) : (
					<div className="bridge-security-actions">
						{status.allowed.includes('totp') && !has('totp') ? (
							<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-security-add="totp" onClick={() => void startTotp()} disabled={busy}>
								{t('security.addTotp')}
							</button>
						) : null}
						{status.allowed.includes('sms') && !has('sms') ? (
							<form noValidate onSubmit={sendPhone} className="bridge-security-phone" data-bridge-security-add="sms">
								<div className="bridge-form-group">
									<label htmlFor="security-phone">{t('field.phone')}</label>
									<PhoneInput
										id="security-phone"
										name="phone"
										value={phone}
										invalid={phoneInvalid}
										onValueChange={(value, invalid) => {
											setPhone(value);
											setPhoneInvalid(invalid);
										}}
										disabled={busy}
										problem={phoneProblem}
										messages={messages}
									/>
								</div>
								<button type="submit" className="bridge-btn bridge-btn-secondary" disabled={busy}>
									{phoneSending ? <Spinner size={16} /> : null} {t('security.addPhone')}
								</button>
							</form>
						) : null}
						{noWay && status.allowed.includes('email') ? (
							<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-security-add="email" onClick={() => void turn(true)} disabled={busy}>
								{t('security.useEmail')}
							</button>
						) : null}
					</div>
				)}

				{status.setUp ? (
					<div className="bridge-security-row" data-bridge-security-recovery="">
						<span>{t('security.codesLeft', { count: status.recoveryCodesLeft })}</span>
						<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-security-new-codes="" onClick={() => void renew()} disabled={busy}>
							{t('security.newCodes')}
						</button>
					</div>
				) : null}
				{status.rememberedDevices > 0 ? (
					<div className="bridge-security-row" data-bridge-security-devices="">
						<span>{t('security.devices', { count: status.rememberedDevices })}</span>
						<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-security-forget="" onClick={() => void forget()} disabled={busy}>
							{t('security.forgetDevices')}
						</button>
					</div>
				) : null}
			</>
		);
	}

	return (
		<div className={`bridge-security ${className ?? ''}`} data-bridge-security="" {...rest}>
			{heading !== null ? <h3>{heading ?? t('security.heading')}</h3> : null}
			{failure ? <Alert variant="error" data-bridge-security-error="">{failure}</Alert> : null}
			{notice ? <Alert variant="info">{notice}</Alert> : null}
			{body()}
			{(showPassword ?? passwords) ? <ChangePassword messages={messages} onError={onError} /> : null}
		</div>
	);
}
