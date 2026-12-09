import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * The library stands on its own, so another app could take `src/components` as it is: it imports only itself and
 * packages, and every custom property it reads is one its tokens define or one of its parts sets
 */

const LIBRARY = path.dirname(fileURLToPath(import.meta.url));

/**
 * The custom properties something other than the library sets at run time: Base UI's on its popups and toasts, and
 * Tailwind's theme
 */
const RUNTIME = new Set([
	'--anchor-width',
	'--available-height',
	'--available-width',
	'--toast-frontmost-height',
	'--toast-height',
	'--toast-index',
	'--toast-offset-y',
	'--toast-swipe-movement-x',
	'--toast-swipe-movement-y',
	'--spacing',
	'--ease-out'
]);

function files(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const full = path.join(dir, entry.name);
		return entry.isDirectory() ? files(full) : [full];
	});
}

const SOURCES = files(LIBRARY)
	.filter((file) => /\.(tsx?|css)$/.test(file))
	.map((file) => ({ file: path.relative(LIBRARY, file), text: readFileSync(file, 'utf8') }));

describe('the library', () => {
	it('should import only itself and packages', () => {
		const outside = SOURCES.flatMap(({ file, text }) =>
			[...text.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)]
				.map((match) => match[1] ?? '')
				.filter((source) =>
					source.startsWith('.')
						? path
								.relative(LIBRARY, path.resolve(LIBRARY, path.dirname(file), source))
								.startsWith('..')
						: source.startsWith('@/')
				)
				.map((source) => `${file}: ${source}`)
		);
		expect(outside).toEqual([]);
	});

	it("should read only the custom properties its tokens define or its parts set, the app's none", () => {
		// Prepare
		const defined = new Set<string>(RUNTIME);
		for (const { text } of SOURCES) {
			for (const match of text.matchAll(/(--[\w-]+)\s*:/g)) {
				defined.add(match[1] ?? '');
			}
			for (const match of text.matchAll(/'(--[\w-]+)'\s*:/g)) {
				defined.add(match[1] ?? '');
			}
		}

		// Act: a read with a fallback is a hook a caller may set, such as `--mask-fade-ramp`
		const unknown = SOURCES.flatMap(({ file, text }) =>
			[
				...text.matchAll(
					/var\((--[\w-]+)\s*([,)])|-\((--[\w-]+)\)|\((?:length|color|number):(--[\w-]+)\)/g
				)
			]
				.filter((match) => match[2] !== ',')
				.map((match) => match[1] ?? match[3] ?? match[4] ?? '')
				.filter((name) => !defined.has(name))
				.map((name) => `${file}: ${name}`)
		);

		// Assert
		expect(unknown).toEqual([]);
	});
});
