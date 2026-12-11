/**
 * The second step, for an app or a workspace that requires it, or a person who turned it on: the code from the
 * person's authenticator app, or one Bridge sent by email or text message; "Use another way" switches between the ways
 * the person may use and a recovery code; "Remember this device" skips the step here for the app's days. The first time,
 * the person sets a way up: an authenticator app (a QR code drawn in the page, and the key to type) or a phone. After
 * setup the recovery codes (or a text-message setup's backup code) are shown once, and the step that follows goes to
 * `onStep` when the person has saved them. Every sign-in form shows it the same way.
 */
import type { SecondStepMethod, SignInStep } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type FormEvent, type HTMLAttributes } from 'react';
import { codeErrorMessage, codeSpent } from '../../core/code-errors.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue } from '../../core/form-check.js';
import { holdSignInPage } from '../../core/guard.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { CodeInput } from '../shared/CodeInput.js';
import { FieldError } from '../shared/FieldError.js';
import { PhoneInput } from '../shared/PhoneInput.js';
import { QrCode } from '../shared/QrCode.js';
import { RecoveryCodes } from '../shared/RecoveryCodes.js';
import { Spinner } from '../shared/Spinner.js';

type Waiting = Extract<SignInStep, { next: 'second_step' } | { next: 'second_step_setup' }>;
type Asking = Extract<Waiting, { next: 'second_step' }>;
type SettingUp = Extract<Waiting, { next: 'second_step_setup' }>;

export interface SecondStepFormProps extends HTMLAttributes<HTMLDivElement> {
	step: Waiting;
	/** The next step: done, the code again, another way, or the setup. */
	onStep: (next: SignInStep) => void;
	messages?: BridgeMessages;
}

const WAY_KEYS = { totp: 'secondStep.way.totp', email: 'secondStep.way.email', sms: 'secondStep.way.sms' } as const;

export function SecondStepForm({ step, onStep, messages, ...rest }: SecondStepFormProps) {
	const t = useTranslator(messages);

	/** Shown once after setup, with the step that follows once the person saved it. */
	const [backup, setBackup] = useState<{ code: string; then: SignInStep } | null>(null);
	const [recovery, setRecovery] = useState<{ codes: readonly string[]; then: SignInStep } | null>(null);
	const [code, setCode] = useState('');
	const [phone, setPhone] = useState('');
	const [recoveryInput, setRecoveryInput] = useState('');
	const [backupInput, setBackupInput] = useState('');
	/** What the form shows: the code, the list of other ways, a recovery code, today's backup code, or the phone setup. */
	const [view, setView] = useState<'code' | 'ways' | 'recovery' | 'backup' | 'phone'>('code');
	const [remember, setRemember] = useState(false);
	/** True while the phone field holds a number that cannot exist for its country. */
	const [phoneInvalid, setPhoneInvalid] = useState(false);
	const [loading, setLoading] = useState(false);
	const busy = useRef(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [spent, setSpent] = useState(false);

	const asking = step.next === 'second_step' ? (step as Asking) : null;
	const settingUp = step.next === 'second_step_setup' ? (step as SettingUp) : null;
	/** An older Bridge texts only, and resets a lost phone with the backup code. */
	const legacyText = asking !== null && asking.method === 'sms' && asking.methods.length <= 1 && asking.expiresIn === undefined;
	const otherWays = asking === null ? [] : asking.methods.filter((each) => each !== asking.method);

	// A finished step has signed the person in already, and the guard would move the sign-in page on before the recovery
	// codes (or the backup code) were saved. The page is held from the moment a code is sent until the person has saved
	// them; their Continue lets go and goes on with the step.
	useEffect(() => holdSignInPage(loading || recovery !== null || backup !== null, 'second-step'), [loading, recovery, backup]);
	useEffect(() => () => holdSignInPage(false, 'second-step'), []);

	/** Saved: the page is let go, and the step that waited goes on. */
	function savedThen(then: SignInStep) {
		setRecovery(null);
		setBackup(null);
		holdSignInPage(false, 'second-step');
		onStep(then);
	}

	async function run(action: () => Promise<SignInStep>) {
		if (busy.current) return;
		busy.current = true;
		setFailure(null);
		setLoading(true);
		// Held before the code goes, not once the answer is in: signing in tells the guard at once.
		holdSignInPage(true, 'second-step');
		try {
			const next = await action();
			setCode('');
			setRecoveryInput('');
			setBackupInput('');
			setSpent(false);
			setView('code');
			if (next.done && next.recoveryCodes !== undefined && next.recoveryCodes.length > 0) setRecovery({ codes: next.recoveryCodes, then: next });
			else if (next.done && next.backupCode !== undefined) setBackup({ code: next.backupCode, then: next });
			else onStep(next);
		} catch (error) {
			setFailure(codeErrorMessage(error, t));
			setSpent(codeSpent(error));
			setCode('');
		} finally {
			busy.current = false;
			setLoading(false);
		}
	}

	const options = () => (remember ? { remember: true } : {});

	// TBP-1085: each form says under its field what blocks it (never the browser's bubble, never a greyed-out button), and
	// Enter shows the same pressed and busy state as a click.
	const checks = useFieldChecks();
	const codeProblem = checks.of('code', code);
	const phoneProblem = checks.of('phone', phone);
	const recoveryProblem = checks.of('recovery', recoveryInput);
	const backupProblem = checks.of('backup', backupInput);

	function formOf(event?: FormEvent<HTMLFormElement>): HTMLFormElement | null {
		return event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : null;
	}

	function submitCode(event?: FormEvent<HTMLFormElement>, typed?: string) {
		event?.preventDefault();
		if (asking === null || busy.current || spent) return;
		const value = typed ?? code;
		if (!checks.check(formOf(event), { code: value.length === 6 ? undefined : t('form.anyCodeMissing') }, { code: value })) return;
		const current = asking;
		void run(() => current.verify(value, options()));
	}

	function submitPhone(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (settingUp === null || busy.current) return;
		const problem = !phone.trim() ? t('form.phoneMissing') : phoneInvalid ? t('phone.invalid') : undefined;
		if (!checks.check(formOf(event), { phone: problem }, { phone })) return;
		const current = settingUp;
		void run(() => current.setUp(phone.trim()));
	}

	function submitRecovery(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (asking === null || busy.current) return;
		const form = formOf(event);
		const typed = fieldValue(form, 'recovery') ?? recoveryInput;
		setRecoveryInput(typed);
		if (!checks.check(form, { recovery: typed.trim() ? undefined : t('form.recoveryCodeMissing') }, { recovery: typed })) return;
		const current = asking;
		void run(() => current.useRecoveryCode(typed.trim(), options()));
	}

	function submitBackup(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (asking === null || busy.current) return;
		const form = formOf(event);
		const typed = fieldValue(form, 'backup') ?? backupInput;
		setBackupInput(typed);
		if (!checks.check(form, { backup: typed.trim() ? undefined : t('form.backupCodeMissing') }, { backup: typed })) return;
		const current = asking;
		void run(() => current.reset(typed.trim()));
	}

	const rememberBox =
		asking !== null && asking.rememberDays > 0 ? (
			<label className="bridge-check">
				<input type="checkbox" checked={remember} onChange={(event) => setRemember(event.currentTarget.checked)} data-bridge-remember-device="" /> {t('secondStep.remember', { days: asking.rememberDays })}
			</label>
		) : null;

	if (recovery) {
		return (
			<AuthFormWrapper heading={t('recovery.heading')} data-bridge-sign-in-step="recovery-codes" {...rest}>
				<RecoveryCodes codes={recovery.codes} t={t} onDone={() => recovery && savedThen(recovery.then)} />
			</AuthFormWrapper>
		);
	}
	if (backup) {
		return (
			<AuthFormWrapper heading={t('secondStep.backupHeading')} data-bridge-sign-in-step="backup-code" {...rest}>
				<p className="bridge-step-desc">{t('secondStep.backupIntro')}</p>
				<div className="bridge-backup-code" data-bridge-backup-code="">{backup.code}</div>
				<button type="button" className="bridge-btn bridge-btn-primary" onClick={() => backup && savedThen(backup.then)}>
					{t('secondStep.continue')}
				</button>
			</AuthFormWrapper>
		);
	}
	if (settingUp) {
		const choosingSetup = settingUp.methods.includes('totp') && view !== 'phone';
		return (
			<AuthFormWrapper heading={choosingSetup ? t('secondStep.chooseSetup') : t('secondStep.setupHeading')} data-bridge-sign-in-step="second-step" data-bridge-second-step="second_step_setup" {...rest}>
				{failure ? <Alert variant="error">{failure}</Alert> : null}
				{choosingSetup ? (
					<>
						<p className="bridge-step-desc">{t('secondStep.chooseSetupIntro')}</p>
						<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-second-step-setup="totp" onClick={() => void run(() => settingUp.setUpTotp())} disabled={loading}>
							{loading ? <Spinner size={16} /> : null} {t('secondStep.setupTotp')}
						</button>
						{settingUp.methods.includes('sms') ? (
							<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-second-step-setup="sms" onClick={() => setView('phone')} disabled={loading}>
								{t('secondStep.setupPhone')}
							</button>
						) : null}
					</>
				) : (
					<>
						<p className="bridge-step-desc">{t('secondStep.setupIntro')}</p>
						<form noValidate onSubmit={submitPhone}>
							<div className="bridge-form-group">
								<label htmlFor="second-step-phone">{t('field.phone')}</label>
								<PhoneInput
									id="second-step-phone"
									name="phone"
									value={phone}
									invalid={phoneInvalid}
									onValueChange={(value, invalid) => {
										setPhone(value);
										setPhoneInvalid(invalid);
									}}
									disabled={loading}
									problem={phoneProblem}
									messages={messages}
								/>
							</div>
							<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
								{loading ? <Spinner size={16} /> : null} {t('secondStep.sendCode')}
							</button>
						</form>
						{settingUp.methods.includes('totp') ? (
							<div className="bridge-forgot-row">
								<button type="button" className="bridge-link" onClick={() => setView('code')} disabled={loading}>
									{t('secondStep.anotherWay')}
								</button>
							</div>
						) : null}
					</>
				)}
			</AuthFormWrapper>
		);
	}
	if (!asking) return null;

	let body;
	if (view === 'ways') {
		body = (
			<>
				<p className="bridge-step-desc">{t('secondStep.anotherWay')}</p>
				<div className="bridge-ways" data-bridge-second-step-ways="">
					{otherWays.map((way) => (
						<button key={way} type="button" className="bridge-btn bridge-btn-secondary" data-bridge-second-step-way={way} onClick={() => void run(() => asking.chooseMethod(way as SecondStepMethod))} disabled={loading}>
							{t(WAY_KEYS[way as keyof typeof WAY_KEYS])}
						</button>
					))}
					{asking.recovery && !legacyText ? (
						<button
							type="button"
							className="bridge-btn bridge-btn-secondary"
							data-bridge-second-step-way="recovery"
							onClick={() => {
								setFailure(null);
								setView('recovery');
							}}
							disabled={loading}
						>
							{t('secondStep.way.recovery')}
						</button>
					) : null}
				</div>
				<div className="bridge-forgot-row">
					<button type="button" className="bridge-link" onClick={() => setView('code')} disabled={loading}>
						{t('action.back')}
					</button>
				</div>
			</>
		);
	} else if (view === 'recovery') {
		body = (
			<>
				<p className="bridge-step-desc">{t('secondStep.recoveryIntro')}</p>
				<form noValidate onSubmit={submitRecovery}>
					<div className="bridge-form-group">
						<label htmlFor="second-step-recovery">{t('field.recoveryCode')}</label>
						<input
							id="second-step-recovery"
							name="recovery"
							type="text"
							autoComplete="off"
							spellCheck={false}
							required
							value={recoveryInput}
							onChange={(event) => setRecoveryInput(event.currentTarget.value)}
							disabled={loading}
							aria-invalid={recoveryProblem ? 'true' : undefined}
							aria-describedby={recoveryProblem ? 'second-step-recovery-problem' : undefined}
						/>
						<FieldError id="second-step-recovery-problem" field="recovery" message={recoveryProblem} />
						{!recoveryProblem ? <FieldError id="second-step-error" field="recovery" message={failure} data-bridge-second-step-error="" /> : null}
					</div>
					{rememberBox}
					<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
						{loading ? <Spinner size={16} /> : null} {t('secondStep.continue')}
					</button>
				</form>
				<div className="bridge-forgot-row">
					<button type="button" className="bridge-link" onClick={() => setView('ways')} disabled={loading}>
						{t('secondStep.anotherWay')}
					</button>
				</div>
			</>
		);
	} else if (view === 'backup') {
		body = (
			<form noValidate onSubmit={submitBackup}>
				<div className="bridge-form-group">
					<label htmlFor="second-step-backup">{t('field.backupCode')}</label>
					<input
						id="second-step-backup"
						name="backup"
						type="text"
						autoComplete="off"
						required
						value={backupInput}
						onChange={(event) => setBackupInput(event.currentTarget.value)}
						disabled={loading}
						aria-invalid={backupProblem ? 'true' : undefined}
						aria-describedby={backupProblem ? 'second-step-backup-problem' : undefined}
					/>
					<FieldError id="second-step-backup-problem" field="backup" message={backupProblem} />
					{!backupProblem ? <FieldError id="second-step-error" field="backup" message={failure} data-bridge-second-step-error="" /> : null}
				</div>
				<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
					{loading ? <Spinner size={16} /> : null} {t('secondStep.continue')}
				</button>
			</form>
		);
	} else {
		body = (
			<>
				{asking.setup ? (
					<>
						<p className="bridge-step-desc">{t('secondStep.scanIntro')}</p>
						<QrCode value={asking.setup.uri} label={t('secondStep.qrLabel')} />
						<div className="bridge-form-group">
							<span className="bridge-key-label">{t('secondStep.keyLabel')}</span>
							<code className="bridge-totp-key" data-bridge-totp-key="">{asking.setup.secret}</code>
						</div>
					</>
				) : asking.method === 'totp' ? (
					<p className="bridge-step-desc">{t('secondStep.totpIntro')}</p>
				) : asking.method === 'email' ? (
					<>
						{asking.note === 'texts_unavailable' ? <Alert variant="info">{t('secondStep.textsUnavailable')}</Alert> : null}
						<p className="bridge-step-desc">{t('secondStep.emailSent', { email: asking.email ?? '' })}</p>
					</>
				) : asking.sent ? (
					<p className="bridge-step-desc">{t('secondStep.codeSent', { phone: asking.phone })}</p>
				) : (
					<Alert variant="error">{t('secondStep.notSent')}</Alert>
				)}
				<form noValidate onSubmit={(event) => submitCode(event)}>
					<CodeInput
						id="second-step-code"
						name="code"
						label={asking.method === 'totp' ? t('field.authenticatorCode') : t('field.code')}
						value={code}
						onValueChange={setCode}
						disabled={loading || spent}
						invalid={failure !== null || codeProblem !== null}
						describedBy={failure ? 'second-step-error' : codeProblem ? 'second-step-code-problem' : undefined}
						error={failure}
						onComplete={(typed) => submitCode(undefined, typed)}
					/>
					<FieldError id="second-step-error" field="code" message={failure} data-bridge-second-step-error="" />
					{!failure ? <FieldError id="second-step-code-problem" field="code" message={codeProblem} /> : null}
					{rememberBox}
					<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading || spent}>
						{loading ? <Spinner size={16} /> : null} {t('secondStep.verify')}
					</button>
				</form>
				{asking.method !== 'totp' ? (
					<div className="bridge-forgot-row">
						<button type="button" className="bridge-link" data-bridge-second-step-resend="" onClick={() => void run(() => asking.resend())} disabled={loading}>
							{t('secondStep.resend')}
						</button>
					</div>
				) : null}
				{legacyText ? (
					<div className="bridge-forgot-row">
						<button type="button" className="bridge-link" data-bridge-second-step-backup="" onClick={() => setView('backup')} disabled={loading}>
							{t('secondStep.useBackup')}
						</button>
					</div>
				) : !asking.setup && (otherWays.length > 0 || asking.recovery) ? (
					<div className="bridge-forgot-row">
						<button
							type="button"
							className="bridge-link"
							data-bridge-second-step-another=""
							onClick={() => {
								setFailure(null);
								setView('ways');
							}}
							disabled={loading}
						>
							{t('secondStep.anotherWay')}
						</button>
					</div>
				) : null}
			</>
		);
	}

	return (
		<AuthFormWrapper
			heading={asking.setup ? t('secondStep.scanHeading') : t('secondStep.heading')}
			data-bridge-sign-in-step="second-step"
			data-bridge-second-step="second_step"
			data-bridge-second-step-method={asking.method}
			{...rest}
		>
			{/* TBP-1142: where a code or recovery code is typed, its refusal is said right under the field instead. */}
			{failure && view === 'ways' ? (
				<Alert variant="error" id="second-step-error" data-bridge-second-step-error="">
					{failure}
				</Alert>
			) : null}
			{body}
		</AuthFormWrapper>
	);
}
