/**
 * How well `query` matches `text`, for ranking ⌘K's results: a title that starts with the query first, then one
 * with a word that does, then the query anywhere. Letters scattered through the text in order only match a query
 * of 4 or more characters, and rank after every other kind, so "pil" never finds Progressive overload. `null` when it doesn't match.
 */
export function matchText(text: string, query: string): TMatch | null {
	const haystack = text.toLowerCase();
	const needle = query.toLowerCase().trim();
	if (needle === '') {
		return null;
	}
	const run = (at: number): number[] => Array.from({ length: needle.length }, (_, i) => at + i);
	if (haystack.startsWith(needle)) {
		return { score: TIER.titlePrefix - haystack.length, positions: run(0) };
	}
	const wordStart = wordStartIndex(haystack, needle);
	if (wordStart >= 0) {
		return { score: TIER.wordPrefix - wordStart, positions: run(wordStart) };
	}
	const at = haystack.indexOf(needle);
	if (at >= 0) {
		return { score: TIER.substring - at, positions: run(at) };
	}
	return needle.length >= SCATTERED_MIN ? scattered(haystack, needle) : null;
}

export interface TMatch {
	score: number;
	/** Indexes of the matched characters */
	positions: number[];
}

// Each kind of match outranks every score of the kinds below it
const TIER = { titlePrefix: 4000, wordPrefix: 3000, substring: 2000 } as const;
const SCATTERED_MIN = 4;

/** Where a word of `haystack` starts with `needle`, `-1` when none does */
function wordStartIndex(haystack: string, needle: string): number {
	let at = haystack.indexOf(needle, 1);
	while (at >= 0) {
		if (/[\s\-_/([.]/.test(haystack[at - 1] ?? '')) {
			return at;
		}
		at = haystack.indexOf(needle, at + 1);
	}
	return -1;
}

/** The query's letters in order, earlier and consecutive ones scoring more, always below 1000 */
function scattered(haystack: string, needle: string): TMatch | null {
	const positions: number[] = [];
	let total = 0;
	let position = 0;
	let streak = 0;
	for (const char of needle.replace(/\s+/g, '')) {
		const found = haystack.indexOf(char, position);
		if (found < 0) {
			return null;
		}
		streak = found === position ? streak + 1 : 0;
		total += 1 + streak * 2 + (found === 0 ? 3 : 0);
		positions.push(found);
		position = found + 1;
	}
	return { score: Math.min(total, 999), positions };
}

/**
 * A search snippet as plain text: Markdown symbols left out, blocks such as a callout's title and body joined
 * with " · " instead of running together. Match marks (`\u0002`, `\u0003`) stay.
 */
export function snippetText(text: string): string {
	return (
		text
			.replace(/^\s*(#{1,6}|[-*+]\s+\[[ xX]\]|[-*+]|\d+\.)\s+/gm, '')
			.replace(/[*_`]+/g, '')
			// A page link as the text it shows; match marks may sit inside it
			.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
			.replace(/<\/?(?:details|summary)[^>]*>/gi, '\n')
			.replace(/^\s*>\s?(?:\[![\w-]+\][+-]?)?/gm, '')
			.split('\n')
			.map((line) => line.replace(/\s+/g, ' ').trim())
			.filter((line) => line !== '')
			.join(' · ')
	);
}
