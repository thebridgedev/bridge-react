/**
 * Every sign-in page from one route: mount it at the auth base and everything under it.
 *
 * ```tsx
 * // React Router
 * <Route path="/auth/*" element={<BridgeAuthRoutes />} />
 * ```
 *
 * The page is read from the address under the auth base (`/auth/sign-in`, `/auth/team`, …), so it works with any
 * router, or none. Serves sign-in (also at `login`, the app's own sign-in path), sign-up, verify-email,
 * forgot-password, set-password, invite, workspaces, handoff, magic-link (a sign-in link's landing), passkey-setup (a
 * passkey setup link's landing), email-change and email-revert (the email change's links, and "This wasn't me"),
 * callback (hosted mode's return from Bridge's page), profile (`<MyProfile>`: the signed-in person's details and
 * Security settings, passkeys and password; signed out, sign-in first and then back, TBP-1074), security
 * (`<ProfileSecuritySettings>`: two-step verification, password, passkeys) and team (`<TeamPanel>`), both signed in only
 * as profile (TBP-1242: the profile menu's Security and Team rows), and device (`<DeviceApproval>`: a TV's or other
 * device's code, approved by the signed-in person; signed out, sign-in first and then back), and phone
 * (`<DeviceSignIn>`: "Sign in with your phone", the code and QR code, while the app has it on, TBP-1216). An app with
 * its own profile page keeps it. An unknown page renders nothing, so the app's own 404 shows.
 *
 * Customising, in rungs:
 *   1. `--bridge-*` CSS tokens restyle the forms.
 *   2. `frame(page, form)` replaces everything around the form on every page; `heading(page)` replaces the form's
 *      heading on each page.
 *   3. To own one page, give it its own route (`/auth/sign-in`) before this one: the other pages keep working.
 *   4. Headless: build on `getBridge()`.
 */
import { readReturnTo, signInPlaceOf, signsInOnHostedPage, withReturnTo, type SignInMismatch } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { chooseEmail, emailChosen, firstView, isCodePage, isTvLike, phoneSignInOf, type PhoneSignIn } from '../../core/phone-sign-in.js';
import { goto } from '../../core/router.js';
import { authPageAt, type AuthPage } from '../../core/routes.js';
import { signInOnServer } from '../../core/server-sign-in.js';
import { mismatchBlocks, mismatchOf, mismatchText, warnMismatch } from '../../core/sign-in-mismatch.js';
import { useConfig, useMe, usePageUrl, useSession, useSignedIn } from '../../react/hooks.js';
import { useTranslator } from '../../react/translator.js';
import { MyProfile } from '../profile/MyProfile.js';
import { ProfileSecuritySettings } from '../profile/SecuritySettings.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { Spinner } from '../shared/Spinner.js';
import { TeamPanel } from '../team/TeamPanel.js';
import { DeviceApproval } from './DeviceApproval.js';
import { DeviceSignIn } from './DeviceSignIn.js';
import { EmailChangeLanding } from './EmailChangeLanding.js';
import { ForgotPassword } from './ForgotPassword.js';
import { HandoffSignIn } from './HandoffSignIn.js';
import { HostedCallback } from './HostedCallback.js';
import { HostedSignIn } from './HostedSignIn.js';
import { InviteLanding } from './InviteLanding.js';
import { MagicLinkLanding } from './MagicLinkLanding.js';
import { PasskeySetupLanding } from './PasskeySetupLanding.js';
import { SetPassword } from './SetPassword.js';
import { SignInForm } from './SignInForm.js';
import { SignUpForm } from './SignUpForm.js';
import { VerifyEmail } from './VerifyEmail.js';
import { WorkspaceChooser } from './WorkspaceChooser.js';

export interface BridgeAuthRoutesProps {
	/** Replaces everything around the form, on every page. */
	frame?: (page: AuthPage, form: ReactNode) => ReactNode;
	/** Replaces the form's heading, per page. */
	heading?: (page: AuthPage) => ReactNode;
	messages?: BridgeMessages;
}

const SETTLING = (
	<div className="bridge-auth-settling" data-bridge-auth-settling="">
		<Spinner size={24} />
	</div>
);

export function BridgeAuthRoutes({ frame, heading, messages }: BridgeAuthRoutesProps) {
	const t = useTranslator(messages);
	const url = usePageUrl();
	const config = useConfig();
	const current = authPageAt(url.pathname.replace(/\/+$/, '') || '/', config?.authBase ?? '/auth');
	const session = useSession();
	const signedIn = useSignedIn();
	const me = useMe();

	/**
	 * Where users sign in, as the app's "Your app" setting says (TBP-871): on Bridge's pages, the sign-in and sign-up pages
	 * hand over to Bridge's hosted page, with no code change. Asked once; an app whose code sets `hosted`, or a page that
	 * signs in for other apps, decides by its config as before. Null while asked.
	 */
	const asks = !config?.hosted && !config?.signInRequests;
	const [onHosted, setOnHosted] = useState<boolean | null>(asks ? null : false);
	/** Where Bridge's page sends the person back then: the app's return path, which is valid on every address it lists. */
	const [hostedReturn, setHostedReturn] = useState<string | undefined>(undefined);
	/**
	 * How the app shows "Sign in with your phone" (TBP-1216), null when it has it off; undefined while asked. A page that
	 * signs in for other apps' requests (Bridge's hosted page) never offers it: the code would sign in this page, not the app.
	 */
	const [phone, setPhone] = useState<PhoneSignIn | null | undefined>(config?.signInRequests || config?.serverSession ? null : undefined);
	const [tvLike, setTvLike] = useState(false);
	const [usesEmail, setUsesEmail] = useState(emailChosen());
	/**
	 * Whether the app's "Users sign in" setting and this code disagree (one console warning either way). A hosted page
	 * that is off: the sign-in pages say so instead of handing over to it (the developer's message in development,
	 * "Sign-in isn't set up yet." otherwise). The code's `hosted` while the app signs in on its own pages: the developer's
	 * message in development; in production the page hands over as before. Undefined while asked; never on a page that
	 * signs in for other apps.
	 */
	const checksSetting = !config?.signInRequests;
	const [mismatch, setMismatch] = useState<SignInMismatch | null | undefined>(checksSetting ? undefined : null);

	useEffect(() => {
		setTvLike(isTvLike());
		if (!asks && phone === null && !checksSetting) return;
		let alive = true;
		getBridge()
			.signIn.options()
			.then((found) => {
				if (!alive) return;
				// In server session mode the phone's code would sign in this page, not the app's server: not offered.
				setPhone(config?.serverSession ? null : phoneSignInOf(found));
				if (checksSetting) {
					const disagree = mismatchOf(found, config?.hosted);
					setMismatch(disagree);
					if (disagree !== null) warnMismatch(disagree);
				}
				if (!asks) return;
				const place = signInPlaceOf(found);
				if (place !== null) setHostedReturn(new URL(place.returnPath, location.origin).toString());
				setOnHosted(signsInOnHostedPage(found));
			})
			.catch(() => {
				if (!alive) return;
				setPhone(null);
				setOnHosted(false);
				setMismatch(null);
			});
		return () => {
			alive = false;
		};
		// Asked once.
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	/**
	 * An app that signs in on Bridge's hosted page (TBP-871) signs in with the phone here, in the app: the code view first
	 * on a TV-like screen or when it is the only way, the hosted page one tap away. Its own forms decide in `<SignInForm>`.
	 */
	const hostedPhoneFirst =
		!usesEmail &&
		phone !== undefined &&
		firstView(phone, { tvLike, toCodePage: isCodePage(readReturnTo(url.href, config?.returnToParam), config?.authBase ?? '/auth') }) === 'code';
	function useEmail() {
		chooseEmail();
		setUsesEmail(true);
	}

	// The profile page or a device's code page signed out (TBP-1074): to sign-in, coming back here after, the code kept in
	// the address. Once the session is known, never while it loads.
	useEffect(() => {
		if ((current !== 'profile' && current !== 'device' && current !== 'security' && current !== 'team') || session.status === 'loading' || signedIn) return;
		const authBase = config?.authBase ?? '/auth';
		void goto(withReturnTo(`${authBase}/sign-in`, `${url.pathname}${url.search}`, config?.returnToParam), { replaceState: true });
	}, [current, session.status, signedIn]);

	/**
	 * Server session mode: the app's server starts the sign-in, and the forms sign in on its request, so a finished
	 * sign-in goes to the server's callback with the code. 'ready' once the request is in use; a message when it could
	 * not start.
	 */
	const serverBase = config?.serverSession ?? null;
	const [serverRequest, setServerRequest] = useState<'starting' | 'ready' | { failed: string }>(serverBase === null ? 'ready' : 'starting');
	// One page view starts one sign-in, not one per render or effect run.
	const serverStarted = useRef(false);
	useEffect(() => {
		if (serverBase === null || serverRequest !== 'starting' || (current !== 'sign-in' && current !== 'sign-up') || onHosted !== false || config?.hosted) return;
		if (serverStarted.current) return;
		serverStarted.current = true;
		signInOnServer(getBridge(), serverBase, readReturnTo(currentHref(), config?.returnToParam) ?? config?.afterSignIn ?? '/')
			.then(() => setServerRequest('ready'))
			.catch((error: unknown) => setServerRequest({ failed: errorMessage(error, t, 'error.unavailable') }));
	}, [serverBase, serverRequest, current, onHosted]);

	function afterSwitch() {
		void goto(readReturnTo(currentHref(), config?.returnToParam) ?? config?.afterSignIn ?? '/', { invalidateAll: true });
	}

	function body(p: AuthPage): ReactNode {
		// A heading of the app's replaces the form's own also when it draws nothing.
		const pageHeading = heading ? <>{heading(p)}</> : undefined;
		if (((p === 'sign-in' || p === 'sign-up') && (onHosted === null || mismatch === undefined)) || ((p === 'phone' || (p === 'sign-in' && (config?.hosted || onHosted))) && phone === undefined)) {
			return SETTLING;
		}
		// Whether this page hands over to Bridge's hosted page, as the branches below decide.
		const handsOver = p === 'sign-in' ? Boolean(config?.hosted || onHosted) : p === 'sign-up' && Boolean(onHosted);
		if (mismatch && mismatchBlocks(mismatch, handsOver)) {
			return (
				<AuthFormWrapper heading={t('login.heading')} headingSnippet={pageHeading} data-bridge-sign-in-mismatch={mismatch}>
					<Alert variant="error">{mismatchText(mismatch, t)}</Alert>
				</AuthFormWrapper>
			);
		}
		if (p === 'phone') {
			if (phone === null) {
				return (
					<AuthFormWrapper heading={t('phone.heading')} headingSnippet={pageHeading} data-bridge-phone-off="">
						<Alert variant="info">{t('phone.off')}</Alert>
						<a className="bridge-btn bridge-btn-primary" href={`${config?.authBase ?? '/auth'}/sign-in`}>
							{t('login.submit')}
						</a>
					</AuthFormWrapper>
				);
			}
			return (
				<DeviceSignIn
					headingSnippet={pageHeading}
					messages={messages}
					onUseEmail={
						phone === 'only'
							? undefined
							: () => {
									chooseEmail();
									void goto(withReturnTo(`${config?.authBase ?? '/auth'}/sign-in`, readReturnTo(currentHref(), config?.returnToParam) ?? '', config?.returnToParam));
								}
					}
					onSignedIn={afterSwitch}
				/>
			);
		}
		if (p === 'sign-in' && (config?.hosted || onHosted) && hostedPhoneFirst) {
			return <DeviceSignIn headingSnippet={pageHeading} messages={messages} onUseEmail={phone === 'only' ? undefined : useEmail} onSignedIn={afterSwitch} />;
		}
		if (p === 'sign-in' && config?.hosted) return <HostedSignIn headingSnippet={pageHeading} messages={messages} />;
		if ((p === 'sign-in' || p === 'sign-up') && onHosted) return <HostedSignIn headingSnippet={pageHeading} messages={messages} page={p} redirectUri={hostedReturn} />;
		if ((p === 'sign-in' || p === 'sign-up') && serverRequest !== 'ready') {
			if (serverRequest === 'starting') return SETTLING;
			return (
				<AuthFormWrapper heading={t('login.heading')} headingSnippet={pageHeading} data-bridge-server-sign-in="failed">
					<Alert variant="error">{serverRequest.failed}</Alert>
				</AuthFormWrapper>
			);
		}
		if (p === 'sign-in') return <SignInForm headingSnippet={pageHeading} messages={messages} />;
		if (p === 'callback') return <HostedCallback headingSnippet={pageHeading} messages={messages} />;
		if (p === 'sign-up') return <SignUpForm headingSnippet={pageHeading} messages={messages} />;
		if (p === 'verify-email') return <VerifyEmail headingSnippet={pageHeading} messages={messages} />;
		if (p === 'forgot-password') return <ForgotPassword headingSnippet={pageHeading} messages={messages} />;
		if (p === 'set-password') return <SetPassword headingSnippet={pageHeading} messages={messages} />;
		if (p === 'invite') return <InviteLanding headingSnippet={pageHeading} messages={messages} />;
		if (p === 'magic-link') return <MagicLinkLanding headingSnippet={pageHeading} messages={messages} />;
		if (p === 'passkey-setup') return <PasskeySetupLanding headingSnippet={pageHeading} messages={messages} />;
		if (p === 'email-change' || p === 'email-revert') return <EmailChangeLanding kind={p} headingSnippet={pageHeading} messages={messages} />;
		if (p === 'handoff') return <HandoffSignIn headingSnippet={pageHeading} messages={messages} />;
		if (p === 'profile') {
			return signedIn ? (
				<div className="bridge-auth-profile" data-bridge-auth-profile="">
					<MyProfile messages={messages} />
				</div>
			) : (
				SETTLING
			);
		}
		if (p === 'security') {
			return signedIn && me.value ? (
				<div className="bridge-auth-profile" data-bridge-auth-security="">
					<ProfileSecuritySettings email={me.value.email} messages={messages} />
				</div>
			) : (
				SETTLING
			);
		}
		if (p === 'team') {
			return signedIn ? (
				<div className="bridge-auth-team" data-bridge-auth-team="">
					<TeamPanel />
				</div>
			) : (
				SETTLING
			);
		}
		if (p === 'device') return signedIn ? <DeviceApproval headingSnippet={pageHeading} messages={messages} /> : SETTLING;
		if (p === 'workspaces') {
			return signedIn ? (
				<AuthFormWrapper heading={t('workspace.chooseHeading')} headingSnippet={pageHeading}>
					<WorkspaceChooser onSwitch={afterSwitch} messages={messages} />
				</AuthFormWrapper>
			) : (
				<SignInForm headingSnippet={pageHeading} messages={messages} />
			);
		}
		return null;
	}

	if (current === null) return null;
	const form = body(current);
	return (
		<div data-bridge-auth-route={current} style={{ display: 'contents' }}>
			{frame ? frame(current, form) : <div className="bridge-auth-page">{form}</div>}
		</div>
	);
}

/** The address now (the sign-in's own navigations may have changed it since this page rendered). */
function currentHref(): string {
	return typeof window === 'undefined' ? 'http://localhost/' : window.location.href;
}
