// The export test (TBP-840, rule 1 of the Bridge plugin rules): every public name bridge-react exports comes from the
// naming table, and every bridge-svelte name the table lists is here under the same name (React has no SvelteKit load
// function, so `bridgeBootstrap` and its invalidation keys are the only ones left out). Names the table does not list
// yet are listed apart in the fixture ("toAdd"), so a new one cannot slip in unnoticed.
// The table's section 5 is copied to test-fixtures/naming-table.json.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as bridge from './index.js';

interface Table {
	svelte: { values: string[]; types: string[] };
	svelteOnly: { values: string[]; types: string[] };
	toAdd: { fromSvelteAlpha43: string[]; react: string[]; reactTypes: string[] };
}

const table = JSON.parse(readFileSync(new URL('../test-fixtures/naming-table.json', import.meta.url), 'utf8')) as Table;

/** The type-only names index.ts exports, read from its source (types leave nothing at runtime). */
function typeExports(): string[] {
	const source = readFileSync(new URL('./index.ts', import.meta.url), 'utf8');
	const names: string[] = [];
	for (const match of source.matchAll(/export (type )?\{([^}]*)\}/g)) {
		for (const raw of match[2].split(',')) {
			const part = raw.trim();
			if (part === '') continue;
			const isType = match[1] !== undefined || part.startsWith('type ');
			const name = part.replace(/^type /, '').split(' as ').at(-1)?.trim() ?? '';
			if (isType) names.push(name);
		}
	}
	return names;
}

describe('the public names (TBP-840)', () => {
	const exported = Object.keys(bridge).sort();
	const allowed = new Set([...table.svelte.values, ...table.toAdd.fromSvelteAlpha43, ...table.toAdd.react]);

	it('exports no value the naming table (or its pending list) does not name', () => {
		expect(exported.filter((name) => !allowed.has(name))).toEqual([]);
	});

	it("exports every bridge-svelte value under the same name, apart from SvelteKit's load function", () => {
		const expected = [...table.svelte.values, ...table.toAdd.fromSvelteAlpha43].filter((name) => !table.svelteOnly.values.includes(name));
		expect(expected.filter((name) => !exported.includes(name))).toEqual([]);
	});

	it('exports the types bridge-svelte does, under the same names, and only listed ones', () => {
		const types = typeExports();
		const allowedTypes = new Set([...table.svelte.types, ...table.toAdd.reactTypes]);
		expect(types.filter((name) => !allowedTypes.has(name))).toEqual([]);
		const expected = table.svelte.types.filter((name) => !table.svelteOnly.types.includes(name));
		expect(expected.filter((name) => !types.includes(name))).toEqual([]);
	});

	it('the setup is <BridgeBootstrap>, never BridgeProvider', () => {
		expect(typeof bridge.BridgeBootstrap).toBe('function');
		expect('BridgeProvider' in bridge).toBe(false);
	});
});
