/**
 * Hand-off mode: signs the person in for a program on their own machine, such as a command-line tool, and sends the code
 * back to the program's loopback address. The program trades the code with its own verifier; no token ever reaches this
 * page, and this page's own session is not touched.
 *
 * It renders only when `<BridgeBootstrap>` has `handoff={{ loopback: true }}`, and it refuses any request whose return
 * address is not `http://127.0.0.1:<port>` or `http://[::1]:<port>`.
 */
import { useConfig } from '../../react/hooks.js';
import { useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { fieldValue, looksLikeEmail } from '../../core/form-check.js';
import { handoffSignIn, readHandoff, returnToProgram, type HandoffState } from '../../core/handoff.js';
import { errorMessage } from '../../core/i18n.js';
import { currentUrl } from '../../core/router.js';
import { useFieldChecks } from '../../react/field-checks.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { FieldError } from '../shared/FieldError.js';
import { PasswordInput } from '../shared/PasswordInput.js';
import { Spinner } from '../shared/Spinner.js';
import { WorkspaceChooser } from './WorkspaceChooser.js';

export interface HandoffSignInProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
	/** The program's name, for the copy. @default `<BridgeBootstrap>`'s `handoff.program` */
	program?: string;
	headingSnippet?: ReactNode;
	/** Called with the address the browser is about to go to. */
	onDone?: (returnUrl: string) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function HandoffSignIn({ program = undefined, headingSnippet, onDone, messages, ...rest }: HandoffSignInProps) {
	const t = useTranslator(messages);
	const handoff = useConfig()?.handoff ?? null;
	const name = program ?? handoff?.program ?? '';

	const [view, setViewState] = useState<HandoffState | null>(null);
	const viewRef = useRef<HandoffState | null>(null);
	const setView = (next: HandoffState | null) => {
		viewRef.current = next;
		setViewState(next);
	};
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [loading, setLoading] = useState(false);
	const busy = useRef(false);
	const [failure, setFailure] = useState<string | null>(null);

	useMountOnce(() => {
		setView(readHandoff(new URLSearchParams(currentUrl().search)));
	});

	function settle(next: HandoffState) {
		setView(next);
		if (next.status === 'done') {
			onDone?.(next.returnUrl);
			returnToProgram(next);
		}
	}

	const checks = useFieldChecks();
	const emailProblem = checks.of('email', email);
	const passwordProblem = checks.of('password', password);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const now = viewRef.current;
		if (busy.current || now?.status !== 'ready') return;
		// Our own checks, under the fields (TBP-1085): what they hold now, also when the browser filled them in (TBP-1103).
		const form = event.currentTarget;
		const typedEmail = fieldValue(form, 'email') ?? email;
		const typedPassword = fieldValue(form, 'password') ?? password;
		setEmail(typedEmail);
		setPassword(typedPassword);
		const found = {
			email: !typedEmail.trim() ? t('form.emailMissing') : !looksLikeEmail(typedEmail) ? t('profile.email.invalid') : undefined,
			password: typedPassword ? undefined : t('form.passwordMissing'),
		};
		if (!checks.check(form, found, { email: typedEmail, password: typedPassword })) return;
		setFailure(null);
		busy.current = true;
		setLoading(true);
		try {
			settle(await handoffSignIn(getBridge(), now.request, { email: typedEmail.trim(), password: typedPassword }));
		} catch (error) {
			setFailure(errorMessage(error, t, 'login.error.invalidCredentials'));
		} finally {
			busy.current = false;
			setLoading(false);
		}
	}

	async function choose(id: string) {
		const now = viewRef.current;
		if (now?.status !== 'workspace') return;
		try {
			settle(await now.choose(id));
		} catch (error) {
			setFailure(errorMessage(error, t, 'workspace.error.select'));
		}
	}

	if (handoff === null) {
		return (
			<AuthFormWrapper heading={null} data-bridge-handoff="not-offered" {...rest}>
				<Alert variant="info">{t('handoff.notOffered')}</Alert>
			</AuthFormWrapper>
		);
	}
	if (view === null) {
		return (
			<AuthFormWrapper heading={null} data-bridge-handoff="loading" {...rest}>
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	if (view.status === 'invalid') {
		return (
			<AuthFormWrapper heading={t('handoff.heading', { program: name })} headingSnippet={headingSnippet} data-bridge-handoff="invalid" {...rest}>
				<Alert variant="error">{t('handoff.invalid', { program: name })}</Alert>
			</AuthFormWrapper>
		);
	}
	if (view.status === 'done') {
		return (
			<AuthFormWrapper heading={t('handoff.heading', { program: name })} headingSnippet={headingSnippet} data-bridge-handoff="done" {...rest}>
				<Alert variant="success">{t('handoff.done', { program: name })}</Alert>
			</AuthFormWrapper>
		);
	}
	if (view.status === 'workspace') {
		return (
			<AuthFormWrapper heading={t('workspace.chooseHeading')} data-bridge-handoff="workspace" {...rest}>
				{failure ? <Alert variant="error">{failure}</Alert> : null}
				<WorkspaceChooser workspaces={view.workspaces} onChoose={choose} messages={messages} />
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper heading={t('handoff.heading', { program: name })} headingSnippet={headingSnippet} data-bridge-handoff="form" {...rest}>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			<form noValidate onSubmit={(event) => void submit(event)}>
				<div className="bridge-form-group">
					<label htmlFor="handoff-email">{t('field.email')}</label>
					<input id="handoff-email" name="email" type="email" autoComplete="username" placeholder={t('placeholder.email')} required value={email} onChange={(event) => setEmail(event.currentTarget.value)} disabled={loading} aria-invalid={emailProblem ? 'true' : undefined} aria-describedby={emailProblem ? 'handoff-email-problem' : undefined} />
					<FieldError id="handoff-email-problem" field="email" message={emailProblem} />
				</div>
				<div className="bridge-form-group">
					<label htmlFor="handoff-password">{t('field.password')}</label>
					<PasswordInput
						id="handoff-password"
						name="password"
						autoComplete="current-password"
						placeholder={t('placeholder.password')}
						required
						value={password}
						onChange={(event) => setPassword(event.currentTarget.value)}
						disabled={loading}
						showLabel={t('action.showPassword')}
						hideLabel={t('action.hidePassword')}
						aria-invalid={passwordProblem ? 'true' : undefined}
						aria-describedby={passwordProblem ? 'handoff-password-problem' : undefined}
					/>
					<FieldError id="handoff-password-problem" field="password" message={passwordProblem} />
				</div>
				<button type="submit" className="bridge-btn bridge-btn-primary" disabled={loading}>
					{loading ? (
						<>
							<Spinner size={16} /> {t('login.submitting')}
						</>
					) : (
						t('login.submit')
					)}
				</button>
			</form>
		</AuthFormWrapper>
	);
}
