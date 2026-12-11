import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PLUGIN_LOCALES } from '../../core/messages.js';

/**
 * TBP-1042: the hint in a new-password field says the app's own minimum length, the same number and the same words
 * as the checklist under it, never a fixed "At least 8 characters" when the app asks for 12 or 15.
 */

const sourceOf = (name: string): string => readFileSync(new URL(`./${name}.tsx`, import.meta.url), 'utf8');

/** Every new-password field of the end-user screens, with how many each screen has. */
const SCREENS: [string, number][] = [
	['SignUpForm', 2],
	['SetPassword', 1],
	['VerifyEmail', 1],
];

describe("the new-password hint follows the app's minimum length (TBP-1042)", () => {
	it.each(SCREENS)("%s: every new-password field's hint is the checklist's minimum, with the app's number", (name, count) => {
		const source = sourceOf(name);
		expect(source).toBeTruthy();
		expect(source).not.toContain("t('placeholder.newPassword')");
		const hints = source.match(/placeholder=\{t\('rules\.minLength', \{ count: minLength \}\)\}/g) ?? [];
		expect(hints).toHaveLength(count);
		expect(source).toMatch(/const minLength = \(?rules|const minLength = options\?\.password\?\.minLength/);
	});

	it('has the words in all 12 languages, with the number in its place', () => {
		const languages = Object.keys(PLUGIN_LOCALES);
		expect(languages).toHaveLength(12);
		for (const language of languages) {
			const text = (PLUGIN_LOCALES as Record<string, Record<string, string>>)[language]?.['rules.minLength'];
			expect(text, language).toMatch(/\{count\}/);
		}
	});
});
