/**
 * A sign-in that goes back to the person's own machine (localhost) on an app in production: Bridge asks for a click, so
 * nothing sends the browser back by itself. The button goes back with the code.
 */
import type { ReactNode } from 'react';
import type { BridgeMessages } from '../../core/config.js';
import { useTranslator } from '../../react/translator.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { safeReturn } from './finish-link.js';

export interface ReturnContinueProps {
	/** Where the button goes: the app's registered return with the code. */
	url: string;
	headingSnippet?: ReactNode;
	messages?: BridgeMessages;
	[rest: string]: unknown;
}

export function ReturnContinue({ url, headingSnippet, messages, ...rest }: ReturnContinueProps) {
	const t = useTranslator(messages);
	const target = safeReturn(url);
	return (
		<AuthFormWrapper heading={t('login.heading')} headingSnippet={headingSnippet} data-bridge-return="continue" {...rest}>
			<p>{t('return.hint')}</p>
			<button type="button" className="bridge-btn bridge-btn-primary" data-bridge-return-continue="" disabled={target === null} onClick={() => target !== null && location.assign(target)}>
				{t('return.continue')}
			</button>
		</AuthFormWrapper>
	);
}
