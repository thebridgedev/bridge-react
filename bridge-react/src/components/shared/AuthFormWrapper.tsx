/**
 * The frame of every sign-in form: an optional heading and description, then the form. Pass `heading={null}` and
 * `description={null}` when your page writes its own title; each is suppressed on its own. `logo` is the app's logo
 * above them, from its sign-in options (none when the app has none).
 */
import type { HTMLAttributes, ReactNode } from 'react';

export interface AuthFormWrapperProps extends HTMLAttributes<HTMLDivElement> {
	/** Heading text. `null` or `''` renders none. */
	heading?: string | null;
	headingSnippet?: ReactNode;
	/** The line under the heading. `null` or `''` renders none. */
	description?: string | null;
	/** The line under the heading, with markup. Wins over `description`. */
	descriptionSnippet?: ReactNode;
	/** The app's logo, drawn above the heading. `null` draws none. */
	logo?: string | null;
	children?: ReactNode;
	[data: `data-${string}`]: unknown;
}

export function AuthFormWrapper({ heading, headingSnippet, description, descriptionSnippet, logo = null, children, ...rest }: AuthFormWrapperProps) {
	return (
		<div data-bridge-auth-form="" {...rest}>
			{logo ? <img className="bridge-app-logo" src={logo} alt="" referrerPolicy="no-referrer" data-bridge-app-logo="" /> : null}
			{headingSnippet !== undefined && headingSnippet !== null ? headingSnippet : heading ? <h2 className="bridge-auth-heading">{heading}</h2> : null}
			{descriptionSnippet !== undefined && descriptionSnippet !== null ? descriptionSnippet : description ? <p className="bridge-step-desc">{description}</p> : null}
			{children}
		</div>
	);
}
