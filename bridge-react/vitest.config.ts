import { defineConfig } from 'vitest/config';

/**
 * Unit tests run in Node against auth-core's fake issuer; component tests render to a string with react-dom/server,
 * or in jsdom where a test says so (`// @vitest-environment jsdom`). Test files live next to the code and are kept out
 * of the npm tarball by the `files` negations in package.json.
 */
export default defineConfig({
	test: {
		include: ['src/**/*.{spec,test}.{ts,tsx}'],
		environment: 'node',
		globals: false,
		testTimeout: 10000,
	},
});
