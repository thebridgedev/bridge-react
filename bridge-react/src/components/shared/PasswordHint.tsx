/**
 * The one short line under a new password's field (TBP-1045), in place of a list of rules: the main rule before anything
 * is typed, then only the first rule the password still breaks, as what to do. With `problem` (the form was sent and
 * something blocks it: a rule, or Bridge's answer such as a leaked password), that message shows instead, as an error.
 */
import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
import { useEffect, useState } from 'react';
import { getBridge } from '../../core/client.js';
import type { BridgeTranslator } from '../../core/i18n.js';
import { passwordHintOf } from '../../core/password-hint.js';

export interface PasswordHintProps {
	rules: PasswordRules | null | undefined;
	password: string;
	/** The address the password is for, when the page knows it. */
	email?: string | null;
	/** What blocks the form at the password, once it was sent. */
	problem?: string | null;
	t: BridgeTranslator;
	/** The id the field's aria-describedby names. */
	id: string;
	/** Other `data-` attributes go on the problem's message, e.g. a component's own hook for its error. */
	[data: `data-${string}`]: unknown;
}

export function PasswordHint({ rules, password, email = null, problem = null, t, id, ...rest }: PasswordHintProps) {
	const hint = passwordHintOf(rules, password, email);

	// TBP-1046: on Warn or Block, a password that meets the rules is checked against public leaks as it is typed (a moment
	// after the last key; only the first five characters of its SHA-1 leave the browser). Warn says so and stops nobody;
	// Block says to choose another, and Bridge refuses it when sent. Off, or an older Bridge that does not say, checks
	// nothing here.
	const mode = (rules as { readonly leakedPasswords?: string } | null | undefined)?.leakedPasswords;
	const [leakedFor, setLeakedFor] = useState<string | null>(null);
	useEffect(() => {
		const typed = password;
		if ((mode !== 'warn' && mode !== 'refuse') || typed === '' || passwordHintOf(rules, typed, email) !== null) return;
		let alive = true;
		const timer = setTimeout(() => {
			const check = (getBridge().password as { leaked?: (password: string) => Promise<boolean | null> }).leaked;
			if (typeof check !== 'function') return;
			void check(typed).then((found) => {
				if (alive && found === true) setLeakedFor(typed);
			});
		}, 350);
		return () => {
			alive = false;
			clearTimeout(timer);
		};
	}, [password, mode, rules, email]);
	const leaked = leakedFor !== null && leakedFor === password;

	if (problem) {
		return (
			<p className="bridge-field-error" id={id} role="alert" data-bridge-field-error="password" data-bridge-password-hint="problem" {...rest}>
				{problem}
			</p>
		);
	}
	if (hint) {
		return (
			<p className="bridge-password-hint" id={id} aria-live="polite" data-bridge-password-hint={hint.kind}>
				{t(hint.key, hint.vars)}
			</p>
		);
	}
	if (leaked) {
		return (
			<p className="bridge-password-hint" id={id} aria-live="polite" data-bridge-password-hint="leaked" data-mode={mode}>
				{mode === 'refuse' ? t('password.leaked.refuse') : t('password.leaked.inline')}
			</p>
		);
	}
	return null;
}
