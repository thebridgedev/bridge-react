/**
 * The app's password rules as a checklist, shown before anyone types and ticked as they type (`checklistOf`). Bridge
 * checks every rule again when the password is saved; "not a common password" and "not the app's name" are checked only
 * there, so they show without a tick.
 */
import type { PasswordRules } from '@nebulr-group/bridge-auth-core';
import type { BridgeTranslator } from '../../core/i18n.js';
import { checklistOf } from '../../core/password-rules.js';

export interface PasswordChecklistProps {
	rules: PasswordRules | null | undefined;
	password: string;
	/** The address the password is for, when the page knows it: the "not your email address" line is ticked then. */
	email?: string | null;
	t: BridgeTranslator;
	id?: string;
}

export function PasswordChecklist({ rules, password, email = null, t, id = undefined }: PasswordChecklistProps) {
	const items = checklistOf(rules, password, email);
	return (
		<div className="bridge-password-rules" data-bridge-password-rules="" id={id}>
			<p className="bridge-password-rules-heading">{t('rules.heading')}</p>
			<ul>
				{items.map((item) => (
					<li key={item.rule} data-bridge-rule={item.rule} data-met={item.met === null ? 'server' : String(item.met)}>
						<span aria-hidden="true">{item.met === true ? '✓' : item.met === null ? '•' : '○'}</span> {t(item.key, item.vars)}
					</li>
				))}
			</ul>
		</div>
	);
}
