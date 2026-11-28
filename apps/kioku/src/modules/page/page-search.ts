import { baseName, pageTitle } from '../workspace';

/**
 * Pages whose name or title holds `query`, without case or accents, those whose name starts with it first, at
 * most `limit`. The `[[` search and Move to list pages this way.
 */
export function matchPages(pages: readonly string[], query: string, limit = 8): string[] {
	const needle = foldText(query.trim());
	return pages
		.filter(
			(path) => needle === '' || foldText(`${baseName(path)} ${pageTitle(path)}`).includes(needle)
		)
		.sort(
			(a, b) =>
				Number(!foldText(baseName(a)).startsWith(needle)) -
				Number(!foldText(baseName(b)).startsWith(needle))
		)
		.slice(0, limit);
}

/** Lowercase without accents, so "cafe" finds "Café" */
export function foldText(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}
