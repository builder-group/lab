import yaml from 'js-yaml';
import type { TRow, TRowPage, TRowQuery, TSearchHit } from './types';

/**
 * The browser host's stand-in for the SQLite index in src-tauri/src/index.rs. It scans the in-memory files on
 * every call and follows the same rules, including SQLite's: numbers sort before text and booleans are 1 and 0.
 */
export function queryRows(files: Map<string, string>, query: TRowQuery): TRowPage {
	const all = [...files.entries()]
		.filter(([path]) => isPage(path) && parentOf(path) === query.folder)
		.map(([path, text]): TRow => ({ path, title: titleOf(path), properties: frontmatter(text) }));
	const matching = all.filter((row) =>
		query.filters.every((filter) => {
			const value = field(row, filter.property);
			return value === undefined ? true : matches(value, filter.op, filter.value);
		})
	);
	matching.sort((a, b) => {
		for (const sort of query.sorts) {
			const result = compareForSort(field(a, sort.property), field(b, sort.property), sort);
			if (result !== 0) {
				return result;
			}
		}
		return collate(a.title, b.title) || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
	});
	return { matching: matching.length, total: all.length, rows: matching.slice(0, query.limit) };
}

export function searchPages(files: Map<string, string>, text: string, limit: number): TSearchHit[] {
	const terms = text
		.split(/\s+/)
		.map((t) => fold(t.replace(/"/g, '')))
		.filter((t) => t !== '');
	if (!terms.length) {
		return [];
	}
	const hits: (TSearchHit & { score: number })[] = [];
	for (const [path, content] of files) {
		if (!isPage(path) || path.split('/').some((part) => part.startsWith('.'))) {
			continue;
		}
		const title = titleOf(path);
		const properties = Object.values(frontmatter(content))
			.map((v) => (v == null ? '' : String(v)))
			.join(' ');
		const body = content.replace(FRONTMATTER, '');
		const columns = [title, properties, body];
		const words = columns.map((column) => fold(column).split(/[^\p{L}\p{N}]+/u));
		const found = terms.every((term) => words.some((list) => list.some((w) => w.startsWith(term))));
		if (!found) {
			continue;
		}
		const hasTerm = (list: string[]): boolean =>
			terms.some((t) => list.some((w) => w.startsWith(t)));
		// Titles count most, then properties, then text, like the index's bm25 weights
		const score = words.reduce(
			(total, list, i) =>
				total + (WEIGHTS[i] ?? 1) * terms.filter((t) => list.some((w) => w.startsWith(t))).length,
			0
		);
		const best = columns.find((_c, i) => hasTerm(words[i] ?? []));
		hits.push({ path, title, snippet: snippet(best ?? body, terms), score });
	}
	return hits
		.sort((a, b) => b.score - a.score)
		.slice(0, limit)
		.map(({ score: _score, ...hit }) => hit);
}

const WEIGHTS = [10, 3, 1];

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/;

function frontmatter(text: string): Record<string, unknown> {
	const match = FRONTMATTER.exec(text);
	try {
		const loaded = match == null ? null : yaml.load(match[1] ?? '', { schema: yaml.CORE_SCHEMA });
		return loaded != null && typeof loaded === 'object' && !Array.isArray(loaded)
			? (loaded as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

function isPage(path: string): boolean {
	return path.toLowerCase().endsWith('.md');
}

function parentOf(path: string): string {
	return path.split('/').slice(0, -1).join('/');
}

function titleOf(path: string): string {
	return (path.split('/').pop() ?? path).replace(/\.md$/i, '');
}

/** A field as SQLite sees it: booleans are numbers, missing is null. `undefined` means the filter is skipped. */
function field(row: TRow, property: string | null): unknown {
	if (property == null) {
		return row.title;
	}
	if (property.includes('"')) {
		return undefined;
	}
	const value = row.properties[property];
	return typeof value === 'boolean' ? Number(value) : (value ?? null);
}

function matches(value: unknown, op: TRowQuery['filters'][number]['op'], target: unknown): boolean {
	const isEmpty = value == null || value === '';
	switch (op) {
		case 'is_empty':
			return isEmpty;
		case 'is_not_empty':
			return !isEmpty;
		case 'is':
			return equals(value, target);
		case 'is_not':
			return typeof target === 'boolean'
				? !equals(value, target)
				: value == null || !equals(value, target);
		case 'contains':
			return value != null && fold(String(value)).includes(fold(String(target)));
		case 'above':
			return value != null && sqlCompare(value, target) > 0;
		case 'below':
			return value != null && sqlCompare(value, target) < 0;
	}
}

function equals(value: unknown, target: unknown): boolean {
	if (typeof target === 'string') {
		return value != null && fold(String(value)) === fold(target);
	}
	if (typeof target === 'boolean') {
		return (value ?? 0) === Number(target);
	}
	return value === target;
}

/** SQLite's order across types: numbers before text, text by code point */
function sqlCompare(a: unknown, b: unknown): number {
	const aIsNumber = typeof a === 'number';
	const bIsNumber = typeof b === 'number';
	if (aIsNumber && bIsNumber) {
		return a - b;
	}
	if (aIsNumber !== bIsNumber) {
		return aIsNumber ? -1 : 1;
	}
	const [x, y] = [String(a), String(b)];
	return x < y ? -1 : x > y ? 1 : 0;
}

function compareForSort(a: unknown, b: unknown, sort: TRowQuery['sorts'][number]): number {
	const aEmpty = a == null || a === '';
	const bEmpty = b == null || b === '';
	// Empty values go last in either direction
	if (aEmpty !== bEmpty) {
		return aEmpty ? 1 : -1;
	}
	const direction = sort.descending ? -1 : 1;
	const { options } = sort;
	if (options?.length) {
		const rank = (v: unknown): number => {
			const i = options.indexOf(v as string);
			return i < 0 ? options.length : i;
		};
		const byRank = rank(a) - rank(b);
		if (byRank !== 0) {
			return byRank * direction;
		}
	}
	const aIsNumber = typeof a === 'number';
	const bIsNumber = typeof b === 'number';
	if (aIsNumber || bIsNumber) {
		return sqlCompare(a, b) * direction;
	}
	return collate(String(a ?? ''), String(b ?? '')) * direction;
}

function fold(text: string): string {
	return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Like the `fold` collation: without case or accents first, accents only break ties */
function collate(a: string, b: string): number {
	const [x, y] = [fold(a), fold(b)];
	if (x !== y) {
		return x < y ? -1 : 1;
	}
	const [p, q] = [a.toLowerCase(), b.toLowerCase()];
	return p < q ? -1 : p > q ? 1 : 0;
}

function snippet(text: string, terms: string[]): string {
	const words = text.split(/(\s+)/);
	const isMatch = (word: string): boolean => terms.some((t) => fold(word).startsWith(t));
	const first = Math.max(0, words.findIndex(isMatch));
	const start = Math.max(0, first - 12);
	const shown = words.slice(start, first + 24);
	const marked = shown.map((w) => (isMatch(w) ? `\u0002${w}\u0003` : w)).join('');
	return `${start > 0 ? '…' : ''}${marked.trim()}${first + 24 < words.length ? '…' : ''}`;
}
