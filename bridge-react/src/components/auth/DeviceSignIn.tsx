/**
 * "Sign in with your phone" on this screen (TBP-1216): the code view. Shows a short code, a QR code of the address with
 * the code filled in (drawn here, nothing is sent anywhere to draw it), the address, Copy link and Cancel, and waits
 * while the person approves on their phone; then this screen is signed in, as for any sign-in. For TVs and other shared
 * screens, and the sign-in page's "Sign in with your phone" (`/auth/phone` of `<BridgeAuthRoutes>`).
 *
 * ```tsx
 * <DeviceSignIn name="Living room TV" />
 * ```
 *
 * The person approves on the app's code page (`<DeviceApproval>`, `/auth/device`) or, for an app that signs in on
 * Bridge's hosted page, on Bridge's. The app switches phone sign-in on in Bridge (Authentication › Login); off, this
 * says so. Built on auth-core's `deviceSignIn.start({ name, page })`.
 */
import { useConfig } from '../../react/hooks.js';
import { isBridgeError, readReturnTo, signsInOnHostedPage, type DeviceSignInStarted } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { defaultDeviceName, isTvLike } from '../../core/phone-sign-in.js';
import { goto } from '../../core/router.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { QrCode } from '../shared/QrCode.js';
import { Spinner } from '../shared/Spinner.js';

export interface DeviceSignInProps extends HTMLAttributes<HTMLDivElement> {
	/**
	 * The name this screen gives itself, shown on the phone's approval and in the person's connected devices.
	 * @default the browser and computer, "Chrome on Mac" (a TV by its kind, "Samsung TV")
	 */
	name?: string;
	/** The app's code page. @default `<origin><authBase>/device`; Bridge's hosted page for an app that signs in there */
	page?: string;
	/** The TV-like layout: bigger code and QR code, side by side. @default whether the screen is TV-like (no mouse or touch, large) */
	large?: boolean;
	/** Heading text. @default "Sign in with your phone"; `null` for none */
	heading?: string | null;
	headingSnippet?: ReactNode;
	/** Shows "Use email instead" when given, and is called when it is pressed. */
	onUseEmail?: () => void;
	/** Called once signed in, instead of the "Signed in as …" screen. @default that screen, whose Continue goes where the sign-in page would */
	onSignedIn?: () => void;
	messages?: BridgeMessages;
}

type Status = 'starting' | 'waiting' | 'stopped' | 'failed' | 'signed-in';

/** The address as the person reads it: no scheme, no query. */
const readable = (url: string) => url.replace(/^https?:\/\//, '').replace(/[?#].*$/, '');
const until = (date: Date) => date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function DeviceSignIn({ name = undefined, page = undefined, large = undefined, heading = undefined, headingSnippet, onUseEmail, onSignedIn, messages, className, ...rest }: DeviceSignInProps) {
	const t = useTranslator(messages);
	const config = useConfig();

	const [status, setStatusState] = useState<Status>('starting');
	const statusRef = useRef<Status>('starting');
	const setStatus = (next: Status) => {
		statusRef.current = next;
		setStatusState(next);
	};
	const [started, setStartedState] = useState<DeviceSignInStarted | null>(null);
	const startedRef = useRef<DeviceSignInStarted | null>(null);
	const setStarted = (next: DeviceSignInStarted | null) => {
		startedRef.current = next;
		setStartedState(next);
	};
	const [failure, setFailure] = useState<string | null>(null);
	const [email, setEmail] = useState<string | null>(null);
	const [copied, setCopied] = useState(false);
	const [tvLike, setTvLike] = useState(false);
	const [shownName, setShownName] = useState('');
	/** Bumped when the component goes (strict mode mounts twice): a start from before it cancels its own flow. */
	const mounts = useRef(0);

	const big = large ?? tvLike;
	const intro = t('phone.intro', { address: '\u0000' }).split('\u0000');

	function plain(error: unknown): string {
		if (isBridgeError(error)) {
			if (error.kind === 'cancelled') return t('phone.denied');
			if (error.kind === 'flow-expired') return t('phone.expired');
			if (error.kind === 'not-offered') return t('phone.off');
		}
		return t('phone.failed');
	}

	/** The approval page: the app's own, unless it signs in on Bridge's hosted page (auth-core's default then). */
	async function codePage(): Promise<string | undefined> {
		if (page !== undefined) return page;
		if (config?.hosted) return undefined;
		try {
			if (signsInOnHostedPage(await getBridge().signIn.options())) return undefined;
		} catch {
			// The options could not be read: the app's own page, which every `<BridgeAuthRoutes>` app has.
		}
		return `${location.origin}${config?.authBase ?? '/auth'}/device`;
	}

	async function start(deviceName: string) {
		setFailure(null);
		setCopied(false);
		setStatus('starting');
		const mine = mounts.current;
		try {
			const bridge = getBridge();
			const s = await bridge.deviceSignIn.start({ name: deviceName, page: await codePage() });
			if (mine !== mounts.current) return s.cancel();
			setStarted(s);
			setStatus('waiting');
			await s.wait();
			const session = bridge.session.get();
			setEmail(session.status === 'signed-in' ? (session.user.email ?? null) : null);
			setStatus('signed-in');
			onSignedIn?.();
		} catch (error) {
			if (statusRef.current === 'stopped' || mine !== mounts.current) return;
			setFailure(plain(error));
			setStatus('failed');
		} finally {
			if (mine === mounts.current) setStarted(null);
		}
	}

	function cancel() {
		setStatus('stopped');
		startedRef.current?.cancel();
	}

	async function copy(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			setCopied(true);
		} catch {
			setCopied(false);
		}
	}

	function goOn() {
		const back = readReturnTo(location.href, config?.returnToParam);
		void goto(back ?? config?.afterSignIn ?? '/', { invalidateAll: true });
	}

	const shownNameRef = useRef('');
	useEffect(() => {
		setTvLike(isTvLike());
		const deviceName = name ?? defaultDeviceName(navigator.userAgent, (browser, system) => t('phone.deviceName', { browser, system }));
		shownNameRef.current = deviceName;
		setShownName(deviceName);
		void start(deviceName);
		return () => {
			mounts.current += 1;
			startedRef.current?.cancel();
		};
		// Started once per mount, as bridge-svelte's onMount.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	return (
		<div className={`bridge-device-sign-in ${big ? 'bridge-device-sign-in-large' : ''} ${className ?? ''}`} data-bridge-device-sign-in={status} {...rest}>
			{status === 'signed-in' && !onSignedIn ? (
				<AuthFormWrapper heading={email === null ? t('phone.signedIn') : t('phone.signedInAs', { email })}>
					<p className="bridge-step-desc">{t('phone.signedInNote', { device: shownName })}</p>
					<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-device-sign-in-continue="" onClick={goOn}>
						{t('phone.continue')}
					</button>
				</AuthFormWrapper>
			) : (
				<AuthFormWrapper heading={heading === undefined ? t('phone.heading') : heading} headingSnippet={headingSnippet}>
					{status === 'starting' || status === 'signed-in' ? (
						<div className="bridge-auth-settling" role="status">
							<Spinner size={24} />
							<span>{t('phone.starting')}</span>
						</div>
					) : status === 'waiting' && started ? (
						<>
							<p className="bridge-step-desc" data-bridge-device-sign-in-intro="">
								{intro[0]}
								<strong className="bridge-device-address" data-bridge-device-sign-in-address="">{readable(started.url)}</strong>
								{intro[1] ?? ''}
							</p>
							<div className="bridge-device-pair">
								<div className="bridge-device-big-code" aria-label={t('device.codeLabel')} data-bridge-device-sign-in-code="">{started.code}</div>
								<QrCode value={started.urlWithCode} label={t('phone.qrLabel')} size={big ? 240 : 176} />
							</div>
							<p className="bridge-device-until">{t('phone.until', { time: until(started.expiresAt) })}</p>
							<div className="bridge-device-actions">
								<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-device-sign-in-copy="" onClick={() => void copy(started.urlWithCode)}>
									{copied ? t('phone.copied') : t('phone.copy')}
								</button>
								<button type="button" className="bridge-btn bridge-btn-secondary" data-bridge-device-sign-in-cancel="" onClick={cancel}>
									{t('phone.cancel')}
								</button>
							</div>
							<div className="bridge-device-waiting" role="status">
								<Spinner size={16} />
								<span>{t('phone.waiting')}</span>
							</div>
						</>
					) : (
						<>
							{status === 'failed' && failure ? <Alert variant="error">{failure}</Alert> : null}
							{status === 'stopped' ? <p className="bridge-step-desc" data-bridge-device-sign-in-stopped="">{t('phone.stopped')}</p> : null}
							<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-device-sign-in-again="" onClick={() => void start(shownNameRef.current)}>
								{t('phone.again')}
							</button>
						</>
					)}
					{onUseEmail ? (
						<div className="bridge-form-footer">
							<button type="button" className="bridge-link" data-bridge-device-sign-in-email="" onClick={onUseEmail}>
								{t('phone.useEmail')}
							</button>
						</div>
					) : null}
				</AuthFormWrapper>
			)}
		</div>
	);
}
