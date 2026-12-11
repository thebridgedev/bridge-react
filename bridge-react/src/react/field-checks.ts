/**
 * A form's own checks, as state (TBP-1085, TBP-1103): the message under each field that blocks the form, shown while the
 * field still holds what was checked (typing in it clears its message), and the cursor on the first one to fix.
 *
 *   const checks = useFieldChecks();
 *   if (!checks.check(form, { email: email.trim() ? undefined : t('form.emailMissing') }, { email })) return;
 *   <FieldError id="x-problem" field="email" message={checks.of('email', email)} />
 */
import { useMemo, useState } from 'react';
import { focusFirstProblem, showPressed, type FieldProblems } from '../core/form-check.js';

export interface FieldChecks {
	/** The message for a field, while it still holds the value it was checked with. */
	of(name: string, value: string): string | null;
	/** Shows the problems found, moves the cursor to the first one, and answers whether the form may be sent. */
	check(form: HTMLFormElement | null | undefined, found: Record<string, string | undefined>, values: Record<string, string>): boolean;
	/** Adds one problem after the form was sent (Bridge's own answer about a field), shown until the field changes. */
	add(name: string, message: string, value: string): void;
	clear(): void;
}

export function useFieldChecks(): FieldChecks {
	const [state, setState] = useState<{ problems: FieldProblems; checked: Record<string, string> }>({ problems: {}, checked: {} });
	return useMemo(
		() => ({
			of(name: string, value: string) {
				const problem = state.problems[name];
				return problem !== undefined && state.checked[name] === value ? problem : null;
			},
			check(form, found, values) {
				showPressed(form);
				const problems: FieldProblems = {};
				for (const [name, message] of Object.entries(found)) if (message !== undefined) problems[name] = message;
				setState({ problems, checked: { ...values } });
				return !focusFirstProblem(form, problems);
			},
			add(name, message, value) {
				setState((s) => ({ problems: { ...s.problems, [name]: message }, checked: { ...s.checked, [name]: value } }));
			},
			clear() {
				setState({ problems: {}, checked: {} });
			},
		}),
		[state],
	);
}
