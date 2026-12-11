/**
 * Hosted mode (`hosted` in the settings), `<auth base>/callback`: where Bridge's hosted page sends the person back. It
 * checks the return (its `state` and issuer) and trades the code with the verifier this browser kept, then goes on to
 * where the person was going. Opened by the hosted page with only `iss` (no request was started), it starts one of its
 * own.
 */
import { useConfig } from '../../react/hooks.js';
import { takeReturnTo } from '@nebulr-group/bridge-auth-core';
import { useState, type ReactNode } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeMessages } from '../../core/config.js';
import { errorMessage } from '../../core/i18n.js';
import { initiatedStep } from '../../core/initiated.js';
import { goto, replaceState } from '../../core/router.js';
import { useMountOnce } from '../../react/once.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { Spinner } from '../shared/Spinner.js';

export interface HostedCallbackProps {
	headingSnippet?: ReactNode;
	messages?: BridgeMessages;
}

export function HostedCallback({ headingSnippet, messages }: HostedCallbackProps) {
	const t = useTranslator(messages);
	const config = useConfig();
	const authBase = config?.authBase ?? '/auth';
	const [failure, setFailure] = useState<string | null>(null);

	useMountOnce(async () => {
		const back = location.href;
		// Bridge's hosted page, opened with no sign-in request, sent the browser here with this app's issuer: start an
		// ordinary sign-in of this app's own, with its own return, so it only ever finishes sign-ins it started. Not in
		// hosted mode, the app's own sign-in or sign-up page.
		const initiated = config ? initiatedStep(back, { issuer: config.issuer, authBase, hosted: config.hosted }) : null;
		if (initiated !== null) {
			replaceState(location.pathname);
			try {
				if (initiated.kind === 'own-page') {
					await goto(initiated.to, { replaceState: true });
					return;
				}
				const hosted = config?.hosted ?? {};
				const redirectUri = hosted.redirectUri ?? new URL(`${authBase}/callback`, location.origin).toString();
				location.replace(
					await getBridge().hosted.start({
						redirectUri,
						...(hosted.linkAddress === undefined ? {} : { linkAddress: hosted.linkAddress }),
						page: initiated.page,
						...(initiated.plan === null ? {} : { plan: initiated.plan }),
						...(initiated.price === null ? {} : { currency: initiated.price.currency, interval: initiated.price.interval }),
					}),
				);
			} catch (error) {
				setFailure(errorMessage(error, t, 'error.unavailable'));
			}
			return;
		}
		// The code and state leave the address bar and the history at once.
		replaceState(location.pathname);
		try {
			await getBridge().hosted.finish(back);
			await goto(takeReturnTo() ?? config?.afterSignIn ?? '/', { invalidateAll: true, replaceState: true });
		} catch (error) {
			setFailure(errorMessage(error, t, 'link.error.invalid'));
		}
	});

	if (failure === null) {
		return (
			<AuthFormWrapper heading={null} data-bridge-hosted="finishing">
				<div className="bridge-auth-settling" data-bridge-auth-settling="">
					<Spinner size={24} />
				</div>
			</AuthFormWrapper>
		);
	}
	return (
		<AuthFormWrapper heading={t('login.heading')} headingSnippet={headingSnippet} data-bridge-hosted="failed">
			<Alert variant="error">{failure}</Alert>
			<div className="bridge-form-footer">
				<a href={`${authBase}/sign-in`} className="bridge-link">{t('action.backToSignIn')}</a>
			</div>
		</AuthFormWrapper>
	);
}
