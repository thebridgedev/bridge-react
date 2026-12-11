// Supported versions (TBP-825, TBP-741): what the READMEs say bridge-react supports is what its peer ranges allow. CI
// proves the range on the oldest and newest React before every publish (.github/workflows/supported-versions.yml).

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const pkg = JSON.parse(readFileSync(join(REPO, 'bridge-react', 'package.json'), 'utf8')) as { peerDependencies: Record<string, string> };

/** The majors a peer range allows: `^18.0.0 || ^19.0.0` -> [18, 19]. Only caret ranges, as the package uses. */
export function majorsOf(range: string): number[] {
	return range
		.split('||')
		.map((part) => part.trim())
		.map((part) => {
			const match = /^\^(\d+)\.\d+\.\d+$/.exec(part);
			if (match === null) throw new Error(`"${part}" is not a caret range; say in the README what it allows and teach this test`);
			return Number(match[1]);
		});
}

/** "18 and 19", "19", "17, 18 and 19". */
function spoken(majors: number[]): string {
	return majors.length === 1 ? String(majors[0]) : `${majors.slice(0, -1).join(', ')} and ${majors.at(-1)}`;
}

/** The "Supported versions" line the READMEs must carry, worked out from the peer ranges. */
export function supportedLine(peers: Record<string, string>): string {
	const react = peers['react'];
	const dom = peers['react-dom'];
	if (react === undefined || dom === undefined) throw new Error('bridge-react peers on react and react-dom');
	if (react !== dom) throw new Error('react and react-dom must have the same peer range');
	return `**Supported versions:** React ${spoken(majorsOf(react))} (peer ranges \`react ${react}\`, \`react-dom ${dom}\`).`;
}

function markdownFiles(dir: string): string[] {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) return markdownFiles(path);
		return name.endsWith('.md') ? [path] : [];
	});
}

const readmes = [join(REPO, 'README.md'), join(REPO, 'bridge-react', 'README.md')];
const docs = [...readmes, ...markdownFiles(join(REPO, 'learning'))];

describe('supported versions', () => {
	it('works the line out from the peer ranges', () => {
		expect(supportedLine({ react: '^18.0.0 || ^19.0.0', 'react-dom': '^18.0.0 || ^19.0.0' })).toBe(
			'**Supported versions:** React 18 and 19 (peer ranges `react ^18.0.0 || ^19.0.0`, `react-dom ^18.0.0 || ^19.0.0`).',
		);
		expect(supportedLine({ react: '^19.0.0', 'react-dom': '^19.0.0' })).toContain('React 19 (');
		expect(() => majorsOf('>=18')).toThrow(/not a caret range/);
	});

	it.each(readmes.map((path) => [relative(REPO, path), path]))('%s states the range the peer ranges allow', (_name, path) => {
		expect(readFileSync(path, 'utf8')).toContain(supportedLine(pkg.peerDependencies));
	});

	it('the CI matrix tests the oldest and the newest supported major', () => {
		const majors = majorsOf(pkg.peerDependencies['react'] ?? '');
		const workflow = readFileSync(join(REPO, '.github', 'workflows', 'supported-versions.yml'), 'utf8');
		const matrices = [...workflow.matchAll(/react: \[([^\]]*)\]/g)].map((m) => m[1].replace(/['\s]/g, '').split(','));
		expect(matrices.length).toBeGreaterThan(0);
		for (const matrix of matrices) expect(matrix).toEqual([String(Math.min(...majors)), String(Math.max(...majors))]);
	});

	it('no page of the docs names React 18 without React 19', () => {
		const alone = docs.flatMap((path) =>
			readFileSync(path, 'utf8')
				.split('\n')
				.map((line, index) => ({ where: `${relative(REPO, path)}:${index + 1}`, line }))
				.filter(({ line }) => /React 18\b/.test(line) && !/\b19\b/.test(line)),
		);
		expect(alone).toEqual([]);
	});
});
