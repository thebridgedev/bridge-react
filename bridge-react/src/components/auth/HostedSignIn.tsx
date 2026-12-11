/**
 * Hosted mode (`hosted` in the settings), the sign-in page: starts a sign-in request at Bridge and sends the browser to
 * the page Bridge hosts for the app. `HostedCallback` finishes it when the person comes back.
 */
import { useConfig } from '../../react/hooks.js';
import { BridgeError, readReturnTo, stashReturnTo } from '@nebulr-group/bridge-auth-core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { leaveFor } from '../../core/leave.js';
import { hostedPageOn, startServerSignIn } from '../../core/server-sign-in.js';
import { currentUrl } from '../../core/router.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { Spinner } from '../shared/Spinner.js';

export interface HostedSignInProps {
	headingSnippet?: ReactNode;
	messages?: BridgeMessages;
	/** Open Bridge's page on its sign-up form. @default 'sign-in' */
	page?: 'sign-in' | 'sign-up';
	/** Where Bridge's page sends the person back. @default the settings' `hosted.redirectUri`, else `<origin><auth base>/callback` */
	redirectUri?: string;
}

export function HostedSignIn({ headingSnippet, messages, page: form = 'sign-in', redirectUri: given = undefined }: HostedSignInProps) {
	const t = useTranslator(messages);
	const config = useConfig();
	const [failure, setFailure] = useState<string | null>(null);
	// A page left in this tab without a reload (back, a link) stops asking for the hosted page again.
	const stopLeaving = useRef<(() => void) | null>(null);
	useEffect(() => () => stopLeaving.current?.(), []);

	useMountOnce(async () => {
		try {
			// Server session mode: the app's server starts the sign-in on Bridge's page and finishes it at its callback.
			if (config?.serverSession) {
				const started = await startServerSignIn(config.serverSession, readReturnTo(currentUrl().href, config.returnToParam) ?? config.afterSignIn);
				const to = hostedPageOn(started, form);
				if (to === null) throw new BridgeError('misconfigured', 'Bridge lists no hosted sign-in page for this app.');
				stopLeaving.current = leaveFor(to);
				return;
			}
			const hosted = config?.hosted ?? {};
			const redirectUri = given ?? hosted.redirectUri ?? new URL(`${config?.authBase ?? '/auth'}/callback`, location.origin).toString();
			// Where to go once signed in survives the trip to Bridge's page, in this tab.
			stashReturnTo(readReturnTo(currentUrl().href, config?.returnToParam));
			// Asked again while this page is still here: WebKit sometimes never finishes the hop to the hosted page (TBP-987, core/leave.ts).
			stopLeaving.current = leaveFor(await getBridge().hosted.start({ redirectUri, ...(form === 'sign-up' ? { page: 'sign-up' as const } : {}), ...(hosted.linkAddress === undefined ? {} : { linkAddress: hosted.linkAddress }) }));
		} catch (error) {
			setFailure(errorMessage(error, t, 'error.unavailable'));
		}
	});

	if (failure === null) {
		return (
			<AuthFormWrapper heading={null} data-bridge-hosted="starting">
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper heading={t('login.heading')} headingSnippet={headingSnippet} data-bridge-hosted="failed">
			<Alert variant="error">{failure}</Alert>
		</AuthFormWrapper>
	);
}
