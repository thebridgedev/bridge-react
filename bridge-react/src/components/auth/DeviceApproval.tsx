/**
 * Sign-in on a device such as a TV, approved here: the page a device's QR code or address opens (`/auth/device`, with
 * `?code=` when scanned). The signed-in person types the code the device shows (or finds it filled in), sees "“Living
 * room TV” wants to sign in as you" with the code and the warning to approve only a code they started, and allows or
 * denies it in their own session. Signed out, `<BridgeAuthRoutes>` sends them to sign in first and back here. The device
 * waits with auth-core's `deviceSignIn.start({ name, page })`.
 */
import { isBridgeError, type DeviceSignInAsk } from '@nebulr-group/bridge-auth-core';
import { useRef, useState, type FormEvent, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { Spinner } from '../shared/Spinner.js';

export interface DeviceApprovalProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
	heading?: string | null;
	headingSnippet?: ReactNode;
	/** The code to start with. @default the page address's `code` */
	code?: string;
	/** Called once the person answered: `true` allowed, `false` denied. */
	onAnswer?: (approved: boolean) => void;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

/** As the device shows it: letters only, upper case, a hyphen after the fourth. */
function tidy(value: string): string {
	const letters = value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 8);
	return letters.length > 4 ? `${letters.slice(0, 4)}-${letters.slice(4)}` : letters;
}

export function DeviceApproval({ heading = undefined, headingSnippet, code: given = undefined, onAnswer, messages, ...rest }: DeviceApprovalProps) {
	const t = useTranslator(messages);
	const [code, setCodeState] = useState('');
	const codeRef = useRef('');
	const setCode = (next: string) => {
		codeRef.current = next;
		setCodeState(next);
	};
	const [ask, setAsk] = useState<DeviceSignInAsk | null>(null);
	const [busy, setBusyState] = useState(false);
	const busyRef = useRef(false);
	const setBusy = (next: boolean) => {
		busyRef.current = next;
		setBusyState(next);
	};
	const [failure, setFailure] = useState<string | null>(null);
	const [answered, setAnswered] = useState<'approved' | 'denied' | null>(null);

	useMountOnce(() => {
		const fromAddress = given ?? new URL(location.href).searchParams.get('code') ?? '';
		setCode(tidy(fromAddress));
		// Scanned: the code is filled in, so the question comes at once; the answer is still the person's own tap.
		if (codeRef.current.length === 9) void open();
	});

	async function open(event?: FormEvent<HTMLFormElement>) {
		event?.preventDefault();
		if (busyRef.current) return;
		setFailure(null);
		const typed = tidy(codeRef.current);
		if (typed.length !== 9) {
			setFailure(t('device.invalid'));
			return;
		}
		setBusy(true);
		try {
			setAsk(await getBridge().deviceSignIn.open(typed));
		} catch (error) {
			setFailure(isBridgeError(error) && error.kind === 'link-invalid' ? t('device.invalid') : errorMessage(error, t));
		} finally {
			setBusy(false);
		}
	}

	async function answer(approve: boolean) {
		if (busyRef.current || ask === null) return;
		setBusy(true);
		setFailure(null);
		try {
			if (approve) await ask.approve();
			else await ask.deny();
			setAnswered(approve ? 'approved' : 'denied');
			onAnswer?.(approve);
		} catch (error) {
			setFailure(errorMessage(error, t));
		} finally {
			setBusy(false);
		}
	}

	if (answered !== null) {
		return (
			<AuthFormWrapper heading={answered === 'approved' ? t('device.approvedHeading') : t('device.deniedHeading')} data-bridge-device-approval={answered} {...rest}>
				<Alert variant={answered === 'approved' ? 'success' : 'info'}>{answered === 'approved' ? t('device.approved') : t('device.denied')}</Alert>
			</AuthFormWrapper>
		);
	}
	if (ask !== null) {
		return (
			<AuthFormWrapper heading={ask.name === null ? t('device.asksUnnamed') : t('device.asks', { device: ask.name })} data-bridge-device-approval="ask" {...rest}>
				{failure ? <Alert variant="error">{failure}</Alert> : null}
				<p className="bridge-device-code" data-bridge-device-code="">{t('device.code', { code: ask.code })}</p>
				<p className="bridge-device-warning" role="note" data-bridge-device-warning="">{t('device.warning')}</p>
				<div className="bridge-device-actions">
					<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-device-allow="" disabled={busy} onClick={() => void answer(true)}>
						{busy ? <Spinner size={16} /> : null} {t('device.allow')}
					</button>
					<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-device-deny="" disabled={busy} onClick={() => void answer(false)}>{t('device.deny')}</button>
				</div>
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper heading={heading === undefined ? t('device.heading') : heading} headingSnippet={headingSnippet} description={t('device.intro')} data-bridge-device-approval="code" {...rest}>
			{failure ? <Alert variant="error">{failure}</Alert> : null}
			<form noValidate onSubmit={(event) => void open(event)}>
				<div className="bridge-form-group">
					<label htmlFor="bridge-device-code">{t('device.codeLabel')}</label>
					<input
						id="bridge-device-code"
						name="code"
						type="text"
						inputMode="text"
						autoComplete="one-time-code"
						autoCapitalize="characters"
						spellCheck={false}
						placeholder="XXXX-XXXX"
						maxLength={12}
						required
						value={code}
						onChange={(event) => setCode(event.currentTarget.value)}
						disabled={busy}
						data-bridge-device-code-input=""
					/>
				</div>
				<button type="submit" className="bridge-btn bridge-btn-primary" disabled={busy} data-bridge-device-continue="">
					{busy ? <Spinner size={16} /> : null} {t('device.continue')}
				</button>
			</form>
		</AuthFormWrapper>
	);
}
