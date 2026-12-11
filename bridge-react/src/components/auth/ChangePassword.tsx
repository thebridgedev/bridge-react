/**
 * Changing the signed-in person's password: the current one, the new one against the app's checklist, and Bridge's
 * answer: a wrong current password, a password used recently ("You've used this password recently"), or done. The
 * person's other devices are signed out; this one stays signed in.
 */
import { isBridgeError, type PasswordRules } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type FormEvent, type HTMLAttributes } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue } from '../../core/form-check.js';
import { errorMessage } from '../../core/i18n.js';
import { passwordHintOf } from '../../core/password-hint.js';
import { withRecheck } from '../../core/recheck.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useSession } from '../../react/hooks.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { FieldError } from '../shared/FieldError.js';
import { PasswordHint } from '../shared/PasswordHint.js';
import { PasswordInput } from '../shared/PasswordInput.js';
import { Spinner } from '../shared/Spinner.js';

export interface ChangePasswordProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children' | 'onChange' | 'onError'> {
	/** Heading above the form. @default "Change password"; `null` for none */
	heading?: string | null;
	onChange?: () => void;
	onError?: (error: unknown) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function ChangePassword({ heading = undefined, onChange, onError, messages, className, ...rest }: ChangePasswordProps) {
	const t = useTranslator(messages);
	const session = useSession();
	const [current, setCurrent] = useState('');
	const [password, setPassword] = useState('');
	const [rules, setRules] = useState<PasswordRules | null>(null);
	const [loading, setLoading] = useState(false);
	const busy = useRef(false);
	const [failure, setFailure] = useState<string | null>(null);
	const [done, setDone] = useState(false);
	const email = session.status === 'signed-in' ? session.user.email : null;
	// TBP-1085: each field's own message under it, never the browser's bubble; the button is never greyed out waiting for one.
	const checks = useFieldChecks();
	const currentProblem = checks.of('current', current);
	const passwordProblem = checks.of('password', password);

	useMountOnce(() => {
		getBridge()
			.signIn.options()
			.then((found) => setRules(found.password ?? null))
			.catch(() => undefined);
	});

	/** A refused change, in the person's words. */
	function changeError(error: unknown): string {
		if (isBridgeError(error) && error.code === 'wrong_password') return t('password.wrongCurrent');
		if (isBridgeError(error) && error.code === 'password_rules' && error.failed?.includes('history')) return t('password.history');
		return errorMessage(error, t, 'error.generic');
	}

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (busy.current) return;
		const form = event.currentTarget;
		const typedCurrent = fieldValue(form, 'current') ?? current;
		const typedPassword = fieldValue(form, 'password') ?? password;
		setCurrent(typedCurrent);
		setPassword(typedPassword);
		const hint = passwordHintOf(rules, typedPassword, email);
		const found = {
			current: typedCurrent ? undefined : t('form.currentPasswordMissing'),
			password: !typedPassword ? t('form.newPasswordMissing') : hint !== null && hint.kind === 'fix' ? t(hint.key, hint.vars) : undefined,
		};
		if (!checks.check(form, found, { current: typedCurrent, password: typedPassword })) return;
		setFailure(null);
		setDone(false);
		busy.current = true;
		setLoading(true);
		try {
			await withRecheck(() => getBridge().password.change({ current: typedCurrent, password: typedPassword }));
			setCurrent('');
			setPassword('');
			setDone(true);
			onChange?.();
		} catch (error) {
			// The current password, the app's rules or a leaked password: said under that field (TBP-1085); the rest at the top.
			if (isBridgeError(error, 'cancelled')) setFailure(null);
			else if (isBridgeError(error) && error.code === 'wrong_password') checks.add('current', changeError(error), typedCurrent);
			else if (isBridgeError(error, 'password-leaked') || (isBridgeError(error) && error.code === 'password_rules')) checks.add('password', changeError(error), typedPassword);
			else setFailure(changeError(error));
			onError?.(error);
		} finally {
			busy.current = false;
			setLoading(false);
		}
	}

	return (
		<div className={`bridge-change-password ${className ?? ''}`} data-bridge-change-password="" {...rest}>
			{heading !== null ? <h3>{heading ?? t('password.changeHeading')}</h3> : null}
			{done ? <Alert variant="success" data-bridge-password-changed="">{t('password.changed')}</Alert> : null}
			{failure ? <Alert variant="error" data-bridge-password-change-error="">{failure}</Alert> : null}
			<form noValidate onSubmit={(event) => void submit(event)}>
				<div className="bridge-form-group">
					<label htmlFor="change-password-current">{t('field.currentPassword')}</label>
					<PasswordInput id="change-password-current" name="current" autoComplete="current-password" required value={current} onChange={(event) => setCurrent(event.currentTarget.value)} disabled={loading} aria-invalid={currentProblem ? 'true' : undefined} aria-describedby={currentProblem ? 'change-password-current-problem' : undefined} showLabel={t('action.showPassword')} hideLabel={t('action.hidePassword')} />
					<FieldError id="change-password-current-problem" field="current" message={currentProblem} data-bridge-password-change-error="" />
				</div>
				<div className="bridge-form-group">
					<label htmlFor="change-password-new">{t('field.newPassword')}</label>
					<PasswordInput id="change-password-new" name="password" autoComplete="new-password" required value={password} onChange={(event) => setPassword(event.currentTarget.value)} disabled={loading} aria-describedby="change-password-rules" aria-invalid={passwordProblem ? 'true' : undefined} showLabel={t('action.showPassword')} hideLabel={t('action.hidePassword')} />
					<PasswordHint id="change-password-rules" rules={rules} password={password} email={email} problem={passwordProblem} t={t} data-bridge-password-change-error="" />
				</div>
				<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
					{loading ? <Spinner size={16} /> : null} {t('password.changeSubmit')}
				</button>
			</form>
		</div>
	);
}
