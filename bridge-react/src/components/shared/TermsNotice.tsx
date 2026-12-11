/**
 * "By continuing you accept [app]'s Terms of Service and Privacy Policy", linked to the app's own pages. Shown by the
 * forms where an account can be made, when the app's sign-in options list `signUpNotice`: the app can switch the line
 * off, and it is not shown while the app has only placeholder pages. A line, not a checkbox. Follows the app's language
 * and the page's link colours.
 */
import type { SignInOptions } from '@nebulr-group/bridge-auth-core';
import type { BridgeMessages } from '../../core/config.js';
import { safePage, termsParts } from '../../core/terms.js';
import { useTranslator } from '../../react/translator.js';

export interface TermsNoticeProps {
	/** The sign-in options' `signUpNotice`: the app's two pages. Nothing is shown without it. */
	notice?: SignInOptions['signUpNotice'] | null;
	/** The app's name, from its profile; the line leaves it out when the app has none. */
	appName?: string | null;
	messages?: BridgeMessages;
}

export function TermsNotice({ notice = undefined, appName = undefined, messages }: TermsNoticeProps) {
	const t = useTranslator(messages);
	if (notice === undefined || notice === null) return null;
	const name = typeof appName === 'string' ? appName.trim() : '';
	// The two links keep their braces here, so the sentence can be split around them.
	const sentence = name === '' ? t('terms.noticeNoApp', { terms: '{terms}', privacy: '{privacy}' }) : t('terms.notice', { app: name, terms: '{terms}', privacy: '{privacy}' });
	const parts = termsParts(sentence, { terms: t('terms.terms'), privacy: t('terms.privacy') });
	const pages = { terms: safePage(notice?.terms), privacy: safePage(notice?.privacy) };
	if (parts.length === 0) return null;
	return (
		<p className="bridge-terms-notice" data-bridge-terms-notice="">
			{parts.map((part, i) =>
				'text' in part ? (
					part.text
				) : pages[part.link] !== null ? (
					<a key={i} className="bridge-link" href={pages[part.link] ?? undefined} target="_blank" rel="noopener noreferrer" data-bridge-terms-link={part.link}>
						{part.label}
					</a>
				) : (
					part.label
				),
			)}
		</p>
	);
}
