/**
 * For component tests carried over from bridge-svelte: renders a React element to HTML on the server renderer (no DOM),
 * in the form bridge-svelte's `render(Component, { props }).body` gave: comments taken out, and an apostrophe in text
 * written as itself (React writes `&#x27;`, Svelte does not escape it).
 */
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';

export function renderHtml(element: ReactElement): string {
	return renderToString(element).replace(/<!--[^>]*-->/g, '').replace(/&#x27;/g, "'");
}
