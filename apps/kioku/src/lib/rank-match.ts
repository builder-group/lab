/*
 * How the window's search fields match what was typed: ⌘K, the / menu, the `[[` and `@` search, Move to and the
 * pickers of `SearchList`. Each matches without case or accents, and those that rank put the same kinds of match
 * first.
 */

/** Lowercase without accents, so "cafe" finds "Café" */
export function foldText(text: string): string {
	return text
		.normalize('NFD')
		.replace(/\p{Diacritic}/gu, '')
		.toLowerCase();
}

/**
 * How well `query` matches `text`, without case or accents: text that starts with the query first, then text
 * with a word that does, then the query anywhere, the shorter text or the earlier place winning within a kind.
 * With `scattered`, as ⌘K asks, the query's letters spread through the text in order also match a query of 4 or
 * more characters, after every other kind, so "pil" never finds Progressive overload but "prol" does. `null`
 * when it doesn't match, or the query is empty.
 */
export function rankMatch(text: string, query: string, options: TRankOptions = {}): TMatch | null {
	const needle = folded(query.trim()).text;
	if (needle === '') {
		return null;
	}
	const haystack = folded(text);
	const found = matchFolded(haystack.text, needle, options.scattered === true);
	if (found == null || haystack.origins == null) {
		return found;
	}
	return { ...found, positions: textPositions(found.positions, haystack.origins, text.length) };
}

export interface TRankOptions {
	/** Whether letters scattered through the text in order match too */
	scattered?: boolean;
}

export interface TMatch {
	kind: TMatchKind;
	/** Higher is better; each kind outranks every score of the kinds after it */
	score: number;
	/** Indexes in the text of the characters the query matched */
	positions: number[];
}

/** The kinds of match, best first */
export type TMatchKind = 'prefix' | 'word' | 'substring' | 'scattered';

// Each kind of match outranks every score of the kinds below it; scattered letters score below 1000
const TIER = { prefix: 4000, word: 3000, substring: 2000 } as const;
const SCATTERED_MIN = 4;

function matchFolded(haystack: string, needle: string, isScattered: boolean): TMatch | null {
	const run = (at: number): number[] => Array.from({ length: needle.length }, (_, i) => at + i);
	if (haystack.startsWith(needle)) {
		return { kind: 'prefix', score: TIER.prefix - haystack.length, positions: run(0) };
	}
	const wordStart = wordStartIndex(haystack, needle);
	if (wordStart >= 0) {
		return { kind: 'word', score: TIER.word - wordStart, positions: run(wordStart) };
	}
	const at = haystack.indexOf(needle);
	if (at >= 0) {
		return { kind: 'substring', score: TIER.substring - at, positions: run(at) };
	}
	return isScattered && needle.length >= SCATTERED_MIN ? scattered(haystack, needle) : null;
}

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

/** The query's letters in order, earlier and consecutive ones scoring more */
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
	return { kind: 'scattered', score: Math.min(total, 999), positions };
}

/**
 * `text` folded, with where in `text` each folded character came from. `origins` is `null` when they are the same
 * places, as for plain ASCII, so most titles fold without a pass per character.
 */
function folded(text: string): { text: string; origins: number[] | null } {
	if (/^[\x20-\x7e]*$/.test(text)) {
		const plain = foldText(text);
		if (plain.length === text.length) {
			return { text: plain, origins: null };
		}
	}
	// Folding each character on its own also keeps a final sigma as σ, so query and text fold alike
	let out = '';
	const origins: number[] = [];
	let at = 0;
	for (const char of text) {
		const one = foldText(char);
		out += one;
		for (let i = 0; i < one.length; i++) {
			origins.push(at);
		}
		at += char.length;
	}
	return { text: out, origins };
}

/** Folded positions as indexes in the text, covering the whole of each character, accents included */
function textPositions(positions: number[], origins: number[], length: number): number[] {
	const marked = new Set<number>();
	for (const position of positions) {
		const start = origins[position] ?? 0;
		let next = position + 1;
		while (origins[next] === start) {
			next++;
		}
		const end = origins[next] ?? length;
		for (let i = start; i < end; i++) {
			marked.add(i);
		}
	}
	return [...marked].sort((a, b) => a - b);
}
