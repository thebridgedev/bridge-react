/**
 * The code screen of an email code (sign-in, sign-up, forgot password): the address the code went to, partly hidden, the
 * six-digit field, "Send a new code" after its 60-second wait, and "Wrong email?" back to the form. A wrong code says how
 * many tries are left; an expired one asks for a new code. Bridge answers the same whether or not the address has an
 * account, so this screen never says which.
 */
import { useEffect, useRef, useState, type FormEvent, type HTMLAttributes } from 'react';
import { codeErrorMessage, codeSpent } from '../../core/code-errors.js';
import { countdown } from '../../core/code-input.js';
import type { BridgeMessages } from '../../core/config.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { CodeInput } from '../shared/CodeInput.js';
import { FieldError } from '../shared/FieldError.js';
import { Spinner } from '../shared/Spinner.js';

export interface EmailCodeScreenProps extends HTMLAttributes<HTMLDivElement> {
	/** The address the code went to, partly hidden, as Bridge gives it. */
	email: string;
	/** Seconds until a new code may be asked for. @default 60 */
	resendIn?: number;
	heading?: string | null;
	/** Why the code was sent, said above it: e.g. a provider that did not confirm the address (TBP-1064). @default none */
	reason?: string | null;
	/** Goes on with the code; a refusal it throws is shown here. */
	verify: (code: string) => Promise<void>;
	/** Asks for a new code; answers the seconds until the next one may be asked for. */
	resend: () => Promise<number>;
	/** "Wrong email?": back to the form. */
	onBack: () => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function EmailCodeScreen({ email, resendIn = 60, heading = undefined, reason = null, verify, resend, onBack, messages, ...rest }: EmailCodeScreenProps) {
	const t = useTranslator(messages);

	const [code, setCode] = useState('');
	const codeRef = useRef('');
	codeRef.current = code;
	const [loading, setLoading] = useState(false);
	const busy = useRef(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [spent, setSpent] = useState(false);
	const [notice, setNotice] = useState<string | null>(null);
	const [waitUntil, setWaitUntil] = useState(0);
	const [now, setNow] = useState(Date.now());
	const left = Math.max(0, Math.ceil((waitUntil - now) / 1000));
	const form = useRef<HTMLFormElement>(null);
	const [focusTick, setFocusTick] = useState(0);

	/**
	 * Puts the cursor in the code field, once it can take it: when the screen opens (the button just pressed is gone), and
	 * after a refused code or a new code (the field, or the button pressed, was disabled meanwhile, which drops the focus).
	 */
	const focusCode = () => setFocusTick((n) => n + 1);
	useEffect(() => {
		const field = form.current?.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]');
		if (field && !field.disabled) field.focus();
	}, [focusTick]);

	useEffect(() => {
		setWaitUntil(Date.now() + resendIn * 1000);
		const timer = setInterval(() => setNow(Date.now()), 1000);
		focusCode();
		return () => clearInterval(timer);
		// Once per mount, as bridge-svelte's onMount.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	const checks = useFieldChecks();
	const codeProblem = checks.of('code', code);

	async function submit(event?: FormEvent<HTMLFormElement>, typed?: string) {
		event?.preventDefault();
		if (busy.current || spent) return;
		const value = typed ?? codeRef.current;
		// Enter or the button with the code not all typed: said under the field (TBP-1085), never a greyed-out button.
		const at = event?.currentTarget instanceof HTMLFormElement ? event.currentTarget : null;
		if (!checks.check(at, { code: value.length === 6 ? undefined : t('form.codeMissing') }, { code: value })) return;
		setFailure(null);
		setNotice(null);
		busy.current = true;
		setLoading(true);
		let refused: string | null = null;
		try {
			await verify(value);
		} catch (error) {
			refused = codeErrorMessage(error, t);
			setFailure(refused);
			setSpent(codeSpent(error));
			setCode('');
		} finally {
			busy.current = false;
			setLoading(false);
		}
		if (refused !== null) focusCode();
	}

	async function again() {
		if (busy.current || left > 0) return;
		setFailure(null);
		busy.current = true;
		setLoading(true);
		let failed = false;
		try {
			const wait = await resend();
			setWaitUntil(Date.now() + wait * 1000);
			setNow(Date.now());
			setSpent(false);
			setCode('');
			setNotice(t('code.resent'));
		} catch (error) {
			failed = true;
			setFailure(codeErrorMessage(error, t));
		} finally {
			busy.current = false;
			setLoading(false);
		}
		if (!failed) focusCode();
	}

	return (
		<AuthFormWrapper heading={heading === undefined ? t('code.heading') : heading} data-bridge-code-screen="" {...rest}>
			{reason ? <p className="bridge-step-desc" data-bridge-code-reason="">{reason}</p> : null}
			<p className="bridge-step-desc" data-bridge-code-sent-to="">{t('code.sentTo', { email })}</p>
			{notice ? <Alert variant="info">{notice}</Alert> : null}
			<form ref={form} noValidate onSubmit={(event) => void submit(event)}>
				<CodeInput
					id="bridge-email-code"
					label={t('field.emailCode')}
					name="code"
					value={code}
					onValueChange={setCode}
					disabled={loading || spent}
					invalid={failure !== null || codeProblem !== null}
					describedBy={failure ? 'bridge-code-error' : codeProblem ? 'bridge-email-code-problem' : undefined}
					error={failure}
					onComplete={(typed) => void submit(undefined, typed)}
				/>
				{/* TBP-1142: a refused code is said right under the boxes. */}
				<FieldError id="bridge-code-error" field="code" message={failure} data-bridge-code-error="" />
				{!failure ? <FieldError id="bridge-email-code-problem" field="code" message={codeProblem} /> : null}
				<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading || spent}>
					{loading ? <Spinner size={16} /> : null} {t('code.verify')}
				</button>
			</form>
			<div className="bridge-forgot-row">
				<button type="button" className="bridge-link" data-bridge-code-resend="" onClick={() => void again()} disabled={loading || left > 0}>
					{left > 0 ? t('code.resendIn', { time: countdown(left) }) : t('code.resend')}
				</button>
			</div>
			<div className="bridge-form-footer">
				<button type="button" className="bridge-link" data-bridge-code-back="" onClick={onBack} disabled={loading}>
					{t('code.wrongEmail')}
				</button>
			</div>
		</AuthFormWrapper>
	);
}
