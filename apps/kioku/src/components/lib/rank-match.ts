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
 * with a word that does, then text whose words start with each of the query's words in any order, as "review
 * weekly" finds Weekly review, then the query anywhere, the shorter text or the earlier place winning within a kind.
 * A match never runs across a space the query doesn't have, so "plant" doesn't find Plan the spring beds. `null` when
 * it doesn't match, or the query is empty.
 */
export function rankMatch(text: string, query: string): TMatch | null {
	const needle = folded(query.trim()).text;
	if (needle === '') {
		return null;
	}
	const haystack = folded(text);
	const found = matchFolded(haystack.text, needle);
	if (found == null || haystack.origins == null) {
		return found;
	}
	return { ...found, positions: textPositions(found.positions, haystack.origins, text.length) };
}

export interface TMatch {
	kind: TMatchKind;
	/** Higher is better; each kind outranks every score of the kinds after it */
	score: number;
	/** Indexes in the text of the characters the query matched */
	positions: number[];
}

/** The kinds of match, best first */
export const MATCH_KINDS = ['prefix', 'word', 'words', 'substring'] as const;
export type TMatchKind = (typeof MATCH_KINDS)[number];

// Each kind of match outranks every score of the kinds below it
const TIER = { prefix: 5000, word: 4000, words: 3000, substring: 2000 } as const;

function matchFolded(haystack: string, needle: string): TMatch | null {
	const run = (at: number, length = needle.length): number[] =>
		Array.from({ length }, (_, i) => at + i);
	if (haystack.startsWith(needle)) {
		return { kind: 'prefix', score: TIER.prefix - haystack.length, positions: run(0) };
	}
	const wordStart = wordStartIndex(haystack, needle);
	if (wordStart >= 0) {
		return { kind: 'word', score: TIER.word - wordStart, positions: run(wordStart) };
	}
	const byWords = everyWord(haystack, needle);
	if (byWords != null) {
		return { kind: 'words', score: TIER.words - haystack.length, positions: byWords };
	}
	const at = haystack.indexOf(needle);
	if (at >= 0) {
		return { kind: 'substring', score: TIER.substring - at, positions: run(at) };
	}
	return null;
}

// What comes before a word: the start of the text, or a space, dash, underscore, slash, bracket or dot
const WORD_BREAK = /[\s\-_/([.]/;

function isWordStart(haystack: string, at: number): boolean {
	return at === 0 || WORD_BREAK.test(haystack[at - 1] ?? '');
}

/** Where a word of `haystack` starts with `needle`, `-1` when none does */
function wordStartIndex(haystack: string, needle: string): number {
	let at = haystack.indexOf(needle, 1);
	while (at >= 0) {
		if (isWordStart(haystack, at)) {
			return at;
		}
		at = haystack.indexOf(needle, at + 1);
	}
	return -1;
}

/** The positions of a query of two or more words that each start a different word of `haystack`, in any order */
function everyWord(haystack: string, needle: string): number[] | null {
	const words = needle.split(/\s+/).filter(Boolean);
	if (words.length < 2) {
		return null;
	}
	const starts = wordStarts(haystack);
	const used = new Set<number>();
	const positions: number[] = [];
	// Longer words first, so "re review" gives "review" its own word before "re" takes it
	for (const word of [...words].sort((a, b) => b.length - a.length)) {
		const start = starts.find((at) => !used.has(at) && haystack.startsWith(word, at));
		if (start == null) {
			return null;
		}
		used.add(start);
		positions.push(...Array.from({ length: word.length }, (_, i) => start + i));
	}
	return positions.sort((a, b) => a - b);
}

/** Where each word of `haystack` starts, with a letter or digit, so "&" in "Review & Retro" is no word */
function wordStarts(haystack: string): number[] {
	const starts: number[] = [];
	for (let at = 0; at < haystack.length; at++) {
		if (isWordStart(haystack, at) && /[\p{L}\p{N}]/u.test(haystack[at] ?? '')) {
			starts.push(at);
		}
	}
	return starts;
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
