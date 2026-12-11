import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { EmailCodeScreen } from './EmailCodeScreen.js';

/**
 * TBP-1043: the email code screen puts the cursor in the code field when it opens, and again after a refused code
 * once the field takes input again. The browser check is the e2e spec `tbp-1043-code-field-focus` (three browsers);
 * this holds the structure.
 */

const source = readFileSync(new URL('./EmailCodeScreen.tsx', import.meta.url), 'utf8');

describe('the code field takes the focus (TBP-1043)', () => {
	it('focuses the code field when the screen opens', () => {
		expect(source).toMatch(/useEffect\(\(\) => \{[\s\S]*?focusCode\(\);[\s\S]*?\}, \[\]\);/);
	});

	it('focuses it again after a refused code, once loading is over and only when it can take input', () => {
		expect(source).toMatch(/finally \{\s*busy\.current = false;\s*setLoading\(false\);\s*\}\s*if \(refused !== null\) focusCode\(\);/);
		// After the render that enables the field again (an effect runs after it), as bridge-svelte's `await tick()`.
		expect(source).toMatch(/useEffect\(\(\) => \{[\s\S]{0,160}if \(field && !field\.disabled\) field\.focus\(\);\s*\}, \[focusTick\]\);/);
	});

	it('names the error for screen readers: an alert, and the field points to it', () => {
		// Since TBP-1142 the refused code is said right under the boxes, in FieldError (role="alert"), not in an Alert at the top.
		expect(source).toMatch(/<FieldError id="bridge-code-error" field="code" message=\{failure\}/);
		expect(source).toMatch(/describedBy=\{failure \? 'bridge-code-error' :/);
	});

	it('renders the same screen as before', () => {
		const html = renderToString(createElement(EmailCodeScreen, { email: 'a…@acme.com', verify: async () => undefined, resend: async () => 60, onBack: () => undefined }));
		expect(html).toContain('id="bridge-email-code"');
		expect(html).toMatch(/autocomplete="one-time-code"/i);
	});
});
