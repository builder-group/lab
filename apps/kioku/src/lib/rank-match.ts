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
 * With `wordStarts`, as ⌘K asks, the query in parts that each start a word, one word after another, also matches,
 * after every other kind, so "wrr" finds Weekly Review & Retro and "lifeos" Life Operating System, but "lifeos"
 * never finds The Life Podcast. Every kind marks
 * runs of the query's letters at the start of a word or the text, never single letters scattered through it. `null`
 * when it doesn't match, or the query is empty.
 */
export function rankMatch(text: string, query: string, options: TRankOptions = {}): TMatch | null {
	const needle = folded(query.trim()).text;
	if (needle === '') {
		return null;
	}
	const haystack = folded(text);
	const found = matchFolded(haystack.text, needle, options.wordStarts === true);
	if (found == null || haystack.origins == null) {
		return found;
	}
	return { ...found, positions: textPositions(found.positions, haystack.origins, text.length) };
}

export interface TRankOptions {
	/** Whether the query in parts that each start a word of the text, in order, matches too */
	wordStarts?: boolean;
}

export interface TMatch {
	kind: TMatchKind;
	/** Higher is better; each kind outranks every score of the kinds after it */
	score: number;
	/** Indexes in the text of the characters the query matched */
	positions: number[];
}

/** The kinds of match, best first */
export const MATCH_KINDS = ['prefix', 'word', 'words', 'substring', 'wordStarts'] as const;
export type TMatchKind = (typeof MATCH_KINDS)[number];

// Each kind of match outranks every score of the kinds below it; word starts score below 1000
const TIER = { prefix: 5000, word: 4000, words: 3000, substring: 2000 } as const;

function matchFolded(haystack: string, needle: string, isWordStarts: boolean): TMatch | null {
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
	return isWordStarts ? wordStarts(haystack, needle) : null;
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
	const starts = wordStarts(haystack, '')?.positions ?? [];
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

/**
 * The query, spaces left out, as parts that each start a word of `haystack`, one word after another, fewer and
 * earlier parts scoring more. With an empty query, every word's start, as positions.
 */
function wordStarts(haystack: string, needle: string): TMatch | null {
	const starts: number[] = [];
	for (let at = 0; at < haystack.length; at++) {
		// A word starts with a letter or digit, so "&" in "Review & Retro" is no word to skip
		if (isWordStart(haystack, at) && /[\p{L}\p{N}]/u.test(haystack[at] ?? '')) {
			starts.push(at);
		}
	}
	const query = needle.replace(/\s+/g, '');
	if (query === '') {
		return { kind: 'wordStarts', score: 0, positions: starts };
	}
	// The first part starts any word and each next part the word after, so the parts read as the title's words
	// rather than letters picked from far apart. The longest part is tried first, so "weekrev" takes "week" before
	// "w", and places known to fail are skipped, so a long title stays quick.
	const failed = new Set<number>();
	const search = (from: number, word: number): number[][] | null => {
		if (from === query.length) {
			return [];
		}
		const key = from * (starts.length + 1) + word;
		if (failed.has(key)) {
			return null;
		}
		const lastWord = from === 0 ? starts.length - 1 : Math.min(word, starts.length - 1);
		for (let w = word; w <= lastWord; w++) {
			const at = starts[w] ?? 0;
			let length = 0;
			while (from + length < query.length && haystack[at + length] === query[from + length]) {
				length++;
			}
			for (let part = length; part > 0; part--) {
				const rest = search(from + part, w + 1);
				if (rest != null) {
					return [Array.from({ length: part }, (_, i) => at + i), ...rest];
				}
			}
		}
		failed.add(key);
		return null;
	};
	const parts = search(0, 0);
	if (parts == null) {
		return null;
	}
	const first = parts[0]?.[0] ?? 0;
	return {
		kind: 'wordStarts',
		score: Math.max(0, 999 - parts.length * 50 - first),
		positions: parts.flat()
	};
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
