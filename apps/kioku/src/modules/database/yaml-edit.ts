import { diffArrays } from 'diff';
import {
	isMap,
	isScalar,
	isSeq,
	parse,
	parseDocument,
	visit,
	type Document,
	type Node,
	type Pair,
	type YAMLMap,
	type YAMLSeq
} from 'yaml';

/*
 * Edits of database.yaml's text that change only the lines the edit is about. The YAML library edits the parsed
 * document, keeping comments, key order and each value's style, and `editYaml` then puts the result back into the
 * file's own lines: a line the edit didn't touch stays byte for byte, even where the library would write it in
 * another style, such as a list indented differently. `mergeValue` sets a value into a node part by part, so a
 * view saved with one more filter changes the lines of that filter only.
 */

/**
 * Parses `text`, lets `change` edit the document and returns the new text, changing only the lines the edit
 * changes. Refuses a file that doesn't parse, since the person or an agent may be mid-edit.
 */
export function editYaml(
	text: string,
	change: (doc: Document) => void,
	refusal = 'database.yaml has a syntax error, so it was not changed'
): string {
	const doc = parseDocument(text);
	if (doc.errors.length || (doc.contents != null && !isMap(doc.contents))) {
		throw new Error(refusal);
	}
	change(doc);
	return inOwnLines(text, toText(doc));
}

/**
 * The document as text, in the style people write by hand: `[A, B]` lists and `{ name: A, group: todo }` maps.
 * The YAML library pads both kinds or neither. Template variables such as `{{start:DD.MM}}` stay as written.
 */
export function toText(doc: Document): string {
	return doc
		.toString({ lineWidth: 0, flowCollectionPadding: false })
		.replace(/(?<!\{)\{(\w[^{}\n]*?:[^{}\n]*)\}(?!\})/g, '{ $1 }');
}

// MARK: - Values

/**
 * `value` as a node in place of `node`: the same node with only what differs set, so every part that stays keeps
 * its style, quotes and comments. A mapping keeps its keys' order and gets new keys where `value` has them; a list
 * keeps the items that stay at its start and end and changes those between in place. A value of another shape
 * replaces the node.
 */
export function mergeValue(doc: Document, node: unknown, value: unknown): unknown {
	if (isScalar(node) && isScalarValue(value)) {
		if (node.value !== value) {
			node.value = value;
		}
		return node;
	}
	if (isMap(node) && isObject(value)) {
		mergeMap(doc, node, value);
		return node;
	}
	if (isSeq(node) && Array.isArray(value)) {
		mergeSeq(doc, node, value);
		return node;
	}
	return newNode(doc, value, null);
}

function mergeMap(doc: Document, node: YAMLMap, value: Record<string, unknown>): void {
	const keys = Object.keys(value);
	node.items = node.items.filter((pair) => keys.includes(keyOf(pair)));
	keys.forEach((key, index) => {
		const pair = node.items.find((p) => keyOf(p) === key);
		if (pair != null) {
			pair.value = mergeValue(doc, pair.value, value[key]) as Node;
			return;
		}
		// A new key goes before the first key that follows it in `value`, else at the end
		const next = node.items.findIndex((p) => keys.indexOf(keyOf(p)) > index);
		const created = doc.createPair(key, newNode(doc, value[key], null)) as Pair<unknown, unknown>;
		node.items.splice(next === -1 ? node.items.length : next, 0, created);
	});
}

function mergeSeq(doc: Document, node: YAMLSeq, value: unknown[]): void {
	const items = node.items;
	let start = 0;
	while (start < items.length && start < value.length && isSame(items[start], value[start])) {
		start++;
	}
	let end = 0;
	while (
		end < items.length - start &&
		end < value.length - start &&
		isSame(items[items.length - 1 - end], value[value.length - 1 - end])
	) {
		end++;
	}
	const middle = value.slice(start, value.length - end);
	const old = items.slice(start, items.length - end);
	// A new item looks like the items beside it, such as `{ name: A, color: red }` among such options
	const sibling = items[start - 1] ?? items[items.length - end] ?? items[0] ?? null;
	const replaced = middle.map((item, i) =>
		i < old.length ? mergeValue(doc, old[i], item) : newNode(doc, item, sibling)
	);
	node.items = [...items.slice(0, start), ...replaced, ...items.slice(items.length - end)];
}

/**
 * A node for a value the file doesn't have yet. A list of short names reads as `[A, B]`, as people and the
 * importer write them; other lists one item per line. `sibling` gives a new list item the flow style of its
 * neighbours.
 */
function newNode(doc: Document, value: unknown, sibling: unknown): unknown {
	const node = doc.createNode(value);
	if (isMap(node) && isMap(sibling)) {
		node.flow = sibling.flow === true;
	}
	visit(node, {
		Seq: (_key, seq) => {
			const names = seq.items.map((item) => (isScalar(item) ? item.value : null));
			const isShort = names.every((n) => typeof n === 'string') && names.join(', ').length <= 80;
			seq.flow = seq.flow === true || (names.length > 0 && isShort);
		}
	});
	return node;
}

function keyOf(pair: Pair<unknown, unknown>): string {
	return String(isScalar(pair.key) ? pair.key.value : pair.key);
}

function isSame(node: unknown, value: unknown): boolean {
	const json: unknown = isScalar(node) || isMap(node) || isSeq(node) ? node.toJSON() : node;
	return isEqual(json, value);
}

/** Deep equality of plain values, keys in any order */
function isEqual(a: unknown, b: unknown): boolean {
	if (a === b) {
		return true;
	}
	if (Array.isArray(a) && Array.isArray(b)) {
		return a.length === b.length && a.every((item, i) => isEqual(item, b[i]));
	}
	if (isObject(a) && isObject(b)) {
		const keys = Object.keys(a);
		return (
			keys.length === Object.keys(b).length &&
			keys.every((key) => key in b && isEqual(a[key], b[key]))
		);
	}
	return false;
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value != null && !Array.isArray(value);
}

function isScalarValue(value: unknown): boolean {
	return value == null || ['string', 'number', 'boolean'].includes(typeof value);
}

// MARK: - Lines

/**
 * `next`, the library's text of the edited file, with every line the edit didn't change as `text` has it. Both
 * texts are compared with the library's text of the file before the edit: where the library writes the file
 * differently from how it is written, the file's lines stay, and where the edit changed lines, the edit's do. Where
 * both touch the same lines, the edit's lines win, as they are the library's style of the same content. The result
 * must read as `next` does, or `next` is the answer.
 */
function inOwnLines(text: string, next: string): string {
	const libraryText = toText(parseDocument(text));
	if (next === libraryText) {
		return text;
	}
	if (libraryText === text) {
		return next;
	}
	const base = lines(libraryText);
	const merged = mergeLines(base, hunks(base, lines(text)), hunks(base, lines(next))).join('');
	return readsAlike(merged, next) ? merged : next;
}

/** A change of the lines from `start` to `end` of the base, to `lines` */
interface THunk {
	start: number;
	end: number;
	lines: string[];
}

function hunks(base: string[], other: string[]): THunk[] {
	const result: THunk[] = [];
	let at = 0;
	let open: THunk | null = null;
	for (const part of diffArrays(base, other)) {
		if (!part.added && !part.removed) {
			if (open != null) {
				result.push(open);
				open = null;
			}
			at += part.value.length;
			continue;
		}
		open ??= { start: at, end: at, lines: [] };
		if (part.removed) {
			at += part.value.length;
			open.end = at;
		} else {
			open.lines.push(...part.value);
		}
	}
	if (open != null) {
		result.push(open);
	}
	return result;
}

/** The base with the file's own hunks and the edit's applied, the edit's alone where they meet */
function mergeLines(base: string[], own: THunk[], edit: THunk[]): string[] {
	const all = [
		...own.map((h) => ({ ...h, isEdit: false })),
		...edit.map((h) => ({ ...h, isEdit: true }))
	].sort((a, b) => a.start - b.start || a.end - b.end);
	const out: string[] = [];
	let at = 0;
	let i = 0;
	while (i < all.length) {
		const first = all[i];
		if (first == null) {
			break;
		}
		const group = [first];
		let end = first.end;
		i++;
		// Hunks that overlap belong together, as do two that insert lines at the same place, whose order is unclear
		const isInsertedAt = (at: number): boolean => group.some((h) => h.start === at && h.end === at);
		for (
			let next = all[i];
			next != null && (next.start < end || (next.start === next.end && isInsertedAt(next.start)));
			next = all[i]
		) {
			group.push(next);
			end = Math.max(end, next.end);
			i++;
		}
		out.push(...base.slice(at, first.start));
		const sides = new Set(group.map((h) => h.isEdit));
		const chosen = sides.size > 1 ? group.filter((h) => h.isEdit) : group;
		let from = first.start;
		for (const hunk of chosen) {
			out.push(...base.slice(from, hunk.start), ...hunk.lines);
			from = hunk.end;
		}
		out.push(...base.slice(from, end));
		at = end;
	}
	out.push(...base.slice(at));
	return out;
}

/** A text's lines, each with its line break */
function lines(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function readsAlike(a: string, b: string): boolean {
	const doc = parseDocument(a);
	return !doc.errors.length && isEqual(doc.toJSON(), parse(b) as unknown);
}
