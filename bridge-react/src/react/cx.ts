/** Joins class names, leaving out the empty ones (Svelte's `class={[...]}`). */
export function cx(...names: Array<string | false | null | undefined>): string | undefined {
	const joined = names.filter((n): n is string => typeof n === 'string' && n !== '').join(' ');
	return joined === '' ? undefined : joined;
}
