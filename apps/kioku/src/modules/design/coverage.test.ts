import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as library from '@/components';
import { DESIGN_CATEGORIES } from './categories';

/**
 * What the library exports that has no examples of its own: the providers and contexts the app mounts once, which
 * every example already sits in, a focus helper the overlays use inside, and the error boundary, whose fallback is its
 * user's
 */
const NOT_SHOWN = new Set<unknown>([
	library.LibraryProvider,
	library.ThemeProvider,
	library.ToastProvider,
	library.TooltipProvider,
	library.PortalContainerContext,
	library.PaneShownContext,
	library.RememberFocus,
	library.ErrorBoundary
]);

// Loaded with the file, as its other imports: every category and all it shows, which takes seconds on a busy Mac that a
// test's own time has no room for
const contents = await Promise.all(DESIGN_CATEGORIES.map((category) => category.load()));

describe('Settings › Components', () => {
	it('should show every component the library exports in a category', () => {
		// Prepare
		const covered = new Set(contents.flatMap((content) => content.covers));

		// Act
		const missing = Object.entries(library)
			.filter(([name, value]) => isComponentName(name) && !NOT_SHOWN.has(value))
			.filter(([, value]) => !covered.has(value))
			.map(([name]) => name);

		// Assert
		expect(missing).toEqual([]);
	});

	it("should show the library's categories from the library alone, as another app would take it", () => {
		// Prepare: a category's folder is its id's, the kit beside them is shared
		const folders = [
			'kit',
			...DESIGN_CATEGORIES.filter((c) => c.group === 'library').map((c) => c.id)
		];

		// Act
		const outside = folders.flatMap((folder) =>
			readdirSync(new URL(`./${folder}/`, import.meta.url))
				.filter((file) => /\.tsx?$/.test(file) && !file.includes('.test.'))
				.flatMap((file) =>
					[
						...readFileSync(new URL(`./${folder}/${file}`, import.meta.url), 'utf8').matchAll(
							/from '([^']+)'/g
						)
					]
						.map((match) => match[1] ?? '')
						.filter(
							(source) =>
								!/^(react|@\/components|\.\/.*|\.\.\/kit\/.*|\.\.\/categories)$/.test(source)
						)
						.map((source) => `${folder}/${file}: ${source}`)
				)
		);

		// Assert
		expect(outside).toEqual([]);
	});

	it('should leave out only what the library exports', () => {
		const exported = new Set<unknown>(Object.values(library));
		expect([...NOT_SHOWN].filter((value) => !exported.has(value))).toEqual([]);
	});
});

/** A component's name, such as `Button`, rather than a constant such as `OVERLAY_ROW` or a hook */
function isComponentName(name: string): boolean {
	return /^[A-Z][a-z]/.test(name);
}
