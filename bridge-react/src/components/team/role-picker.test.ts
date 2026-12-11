/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import { assignRefusal } from './refusal.js';

/**
 * The team dialogs' role picker (TBP-1252): every role, those the person may not assign greyed with Bridge's reason, and
 * a refused assignment shown as Bridge words it. The screens never work out who may assign what: they show Bridge's answer.
 */

const files = import.meta.glob('./*.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const picker = files['./RolePicker.tsx'] as string;
const edit = files['./EditMemberDialog.tsx'] as string;
const invite = files['./InviteDialog.tsx'] as string;

describe('the role picker', () => {
	it("asks Bridge which roles the person may assign, for the member being edited, and shows every one", () => {
		expect(edit).toMatch(/team\.roles\.forAssigning\(member \? \{ memberId: member\.id \} : \{\}\)/);
		expect(invite).toMatch(/team\.roles\.forAssigning\(\)/);
		for (const dialog of [edit, invite]) {
			expect(dialog).toMatch(/<RolePicker /);
			expect(dialog).not.toMatch(/assignable: true \}\)/);
			// No screen reads a role's privileges to decide.
			expect(dialog).not.toMatch(/\.privileges/);
		}
	});

	it("greys a role the person may not assign and says Bridge's reason under it; the member's own role stays selectable", () => {
		expect(picker).toMatch(/aria-disabled=\{can \? undefined : 'true'\}/);
		expect(picker).toMatch(/\{!can && role\.reason \? \(/);
		expect(picker).toMatch(/const selectable = \(role: RoleRow\) => role\.assignable \|\| role\.key === current;/);
		expect(picker).toMatch(/role="listbox"/);
		expect(picker).toMatch(/role="option"/);
	});

	it("shows a refusal as Bridge words it: \"Can't assign Billing\" and the reason", () => {
		const refusal = { problem: { status: 403, code: 'no-grant-above-held', heading: "Can't assign Billing", reason: "Admins can't grant: Manage billing", reasonWithKeys: "Admins can't grant: billing:manage", missing: ['billing:manage'] } };
		expect(assignRefusal(refusal)).toEqual({ heading: "Can't assign Billing", reason: "Admins can't grant: Manage billing" });
		expect(assignRefusal({ problem: { status: 403, code: 'privilege-missing' } })).toBeNull();
		expect(assignRefusal({ problem: null })).toBeNull();
		expect(assignRefusal(new Error('network'))).toBeNull();
		expect(assignRefusal(null)).toBeNull();
		for (const dialog of [edit, invite]) expect(dialog).toMatch(/<span className="bridge-team-refusal-heading">\{refused\.heading\}<\/span>\s*\{refused\.reason\}/);
	});
});
