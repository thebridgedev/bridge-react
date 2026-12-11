/** A link that was used already, or has expired: says so clearly, with a way to get a new one. */
import type { HTMLAttributes, ReactNode } from 'react';
import type { BridgeMessages } from '../../core/config.js';
import { useTranslator } from '../../react/translator.js';
import { Alert } from '../shared/Alert.js';
import { AuthFormWrapper } from '../shared/AuthFormWrapper.js';
import { NoReferrer } from '../shared/NoReferrer.js';

export interface LinkGoneProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
	heading: string | null;
	headingSnippet?: ReactNode;
	/** Which it is. */
	state: 'used' | 'expired';
	/** Where a new link is asked for. */
	href: string;
	messages?: BridgeMessages;
	[data: `data-${string}`]: unknown;
}

export function LinkGone({ heading, headingSnippet, state, href, messages, ...rest }: LinkGoneProps) {
	const t = useTranslator(messages);
	return (
		<>
			<NoReferrer />
			<AuthFormWrapper heading={heading} headingSnippet={headingSnippet} data-bridge-link={state} {...rest}>
				<Alert variant="error">{state === 'used' ? t('link.used') : t('link.expired')}</Alert>
				<div className="bridge-form-footer">
					<a href={href} className="bridge-link" data-bridge-link-new="">{t('link.getNew')}</a>
				</div>
			</AuthFormWrapper>
		</>
	);
}
