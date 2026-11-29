import { parserCtx } from '@milkdown/kit/core';
import {
	DOMSerializer,
	Fragment,
	type Node as ProseNode,
	type Schema
} from '@milkdown/kit/prose/model';
import { Plugin, PluginKey } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { diffArrays, diffWordsWithSpace } from 'diff';

/**
 * Marks a page part's changes against `before`, in the editor's own read-only rendering so the page keeps its exact
 * look: new words highlighted, removed words small and struck through beside them, blocks that only changed their
 * formatting, settings or type labelled "Changed", and whole removed blocks as a slim marker that shows them on a
 * click. `before` is parsed by the same editor, so both sides read alike.
 */
export function pageMarks(before: string): ReturnType<typeof $prose> {
	return $prose((ctx) => {
		let old: ProseNode | null = null;
		// The parser is ready once the editor creates its state, after plugins are set up
		const oldDoc = (): ProseNode => (old ??= ctx.get(parserCtx)(before));
		const decorate = (doc: ProseNode): DecorationSet =>
			DecorationSet.create(doc, toDecorations(diffMarks(oldDoc(), doc), doc.type.schema));
		return new Plugin<DecorationSet>({
			key: KEY,
			state: {
				init: (_config, state) => decorate(state.doc),
				// Plugins adjust the document right after loading
				apply: (tr, set) => (tr.docChanged ? decorate(tr.doc) : set)
			},
			props: { decorations: (state) => KEY.getState(state) }
		});
	});
}

const KEY = new PluginKey<DecorationSet>('kioku-page-marks');

/**
 * The marks of `pageMarks` for any editor's documents, such as the editor kernel's: `after`'s changes against
 * `before`, as decorations on `after`
 */
export function pageMarkDecorations(before: ProseNode, after: ProseNode): Decoration[] {
	return toDecorations(diffMarks(before, after), after.type.schema);
}

/** What changed from one document to the other, by positions in `after` */
export type TPageMark =
	| { kind: 'inserted'; from: number; to: number }
	| { kind: 'insertedBlock'; from: number; to: number }
	| { kind: 'removed'; at: number; text: string }
	| { kind: 'changed'; at: number; isInline: boolean }
	| { kind: 'removedBlocks'; at: number; nodes: ProseNode[] };

/**
 * Lines up the two documents' top-level blocks, pairing a block with its edited self, or a block of the same kind
 * that takes its place, and marks each pair: words inside, or "Changed" when only its formatting, settings or type
 * changed. Blocks only `after` has are new, blocks only `before` has are removed.
 */
export function diffMarks(before: ProseNode, after: ProseNode): TPageMark[] {
	const olds = topBlocks(before);
	const news = topBlocks(after);
	const marks: TPageMark[] = [];
	let removed: ProseNode[] = [];
	let oi = 0;
	let ni = 0;
	// Removed blocks show where they were: before the next block that stays
	const endRemoved = (): void => {
		if (removed.length > 0) {
			marks.push({
				kind: 'removedBlocks',
				at: news[ni]?.pos ?? after.content.size,
				nodes: removed
			});
			removed = [];
		}
	};
	for (const op of diffArrays(olds, news, { comparator: (a, b) => isSameBlock(a.node, b.node) })) {
		const count = op.count;
		if (op.removed) {
			removed.push(...olds.slice(oi, oi + count).map((b) => b.node));
			oi += count;
			continue;
		}
		if (op.added) {
			// A block rewritten in place stays one block: its old words struck, its new ones highlighted
			let paired = 0;
			for (const block of news.slice(ni, ni + count)) {
				const old = removed[paired];
				if (old == null || old.type !== block.node.type) {
					break;
				}
				marks.push(...pairMarks(old, block));
				paired++;
			}
			removed = removed.slice(paired);
			ni += paired;
			endRemoved();
			for (const block of news.slice(ni, ni + count - paired)) {
				marks.push(...insertedMarks(block));
			}
			ni += count - paired;
			continue;
		}
		endRemoved();
		for (let k = 0; k < count; k++) {
			const old = olds[oi + k];
			const now = news[ni + k];
			if (old != null && now != null && !old.node.eq(now.node)) {
				marks.push(...pairMarks(old.node, now));
			}
		}
		oi += count;
		ni += count;
	}
	endRemoved();
	return marks;
}

interface TBlock {
	node: ProseNode;
	pos: number;
}

/** A document's top-level blocks, without empty lines, which the editor keeps for typing */
function topBlocks(doc: ProseNode): TBlock[] {
	const blocks: TBlock[] = [];
	doc.forEach((node, pos) => {
		if (!(node.isTextblock && node.content.size === 0)) {
			blocks.push({ node, pos });
		}
	});
	return blocks;
}

/** The same block, maybe edited: equal, the same words, or the same kind of block keeping most of its words */
function isSameBlock(a: ProseNode, b: ProseNode): boolean {
	if (a.eq(b)) {
		return true;
	}
	const before = textOf(a, 0).text;
	const after = textOf(b, 0).text;
	return before === after || (a.type === b.type && isMostlyKept(before, after));
}

/** Whether at least about half of the longer text stays, so marking words inside it helps */
function isMostlyKept(before: string, after: string): boolean {
	const kept = diffWordsWithSpace(before, after)
		.filter((w) => !w.added && !w.removed)
		.reduce((sum, w) => sum + w.value.trim().length, 0);
	return kept > 0 && kept >= Math.max(before.trim().length, after.trim().length) * 0.45;
}

function insertedMarks(block: TBlock): TPageMark[] {
	const { text, pos } = textOf(block.node, block.pos + 1);
	const first = pos[0];
	const last = pos.at(-1);
	if (block.node.isLeaf || first == null || last == null || text.trim() === '') {
		return [{ kind: 'insertedBlock', from: block.pos, to: block.pos + block.node.nodeSize }];
	}
	return [{ kind: 'inserted', from: first, to: last + 1 }];
}

/** A block and its edited self: its words, and "Changed" when its formatting, settings or type changed */
function pairMarks(old: ProseNode, now: TBlock): TPageMark[] {
	const before = textOf(old, 0).text;
	const after = textOf(now.node, now.pos + 1);
	const changed = changedMark(now);
	if (before === after.text || now.node.isLeaf) {
		return [changed];
	}
	const marks = wordMarks(before, after);
	return old.type !== now.node.type || !sameAttrs(old, now.node) ? [changed, ...marks] : marks;
}

/** "Changed" before the block's first words, or before the block when it has none, such as an image */
function changedMark(block: TBlock): TPageMark {
	if (block.node.isTextblock) {
		return { kind: 'changed', at: block.pos + 1, isInline: true };
	}
	let at: number | null = null;
	block.node.descendants((child, offset) => {
		if (at == null && child.isTextblock) {
			at = block.pos + 1 + offset + 1;
		}
		return at == null;
	});
	return at == null
		? { kind: 'changed', at: block.pos, isInline: false }
		: { kind: 'changed', at, isInline: true };
}

function sameAttrs(a: ProseNode, b: ProseNode): boolean {
	return JSON.stringify(a.attrs) === JSON.stringify(b.attrs);
}

/** New words as ranges in the document, removed words where they were */
function wordMarks(before: string, after: TText): TPageMark[] {
	const marks: TPageMark[] = [];
	const end = (after.pos.at(-1) ?? 0) + 1;
	const at = (index: number): number => after.pos[index] ?? end;
	let index = 0;
	for (const word of diffWordsWithSpace(before, after.text)) {
		if (word.removed) {
			const text = word.value.replace(/\uFFFC/g, '').replace(/\s*\n\s*/g, ' ');
			if (text.trim() !== '') {
				marks.push({ kind: 'removed', at: at(index), text });
			}
			continue;
		}
		const next = index + word.value.length;
		if (word.added && word.value.trim() !== '') {
			marks.push({ kind: 'inserted', from: at(index), to: (after.pos[next - 1] ?? end - 1) + 1 });
		}
		index = next;
	}
	return marks;
}

/** A block's text, its text blocks on lines of their own, and where each character is in the document */
interface TText {
	text: string;
	pos: number[];
}

/**
 * `node`'s text with `start` as the position of its content: text characters, inline atoms such as page links by
 * their text, and a line break between text blocks
 */
function textOf(node: ProseNode, start: number): TText {
	let text = '';
	const pos: number[] = [];
	const add = (value: string, at: (i: number) => number): void => {
		for (let i = 0; i < value.length; i++) {
			text += value[i];
			pos.push(at(i));
		}
	};
	if (node.isTextblock || node.isLeaf) {
		addInline(node, start, add);
		return { text, pos };
	}
	node.descendants((child, offset) => {
		if (!child.isTextblock) {
			return true;
		}
		if (text !== '') {
			add('\n', () => start + offset);
		}
		addInline(child, start + offset + 1, add);
		return false;
	});
	return { text, pos };
}

function addInline(
	node: ProseNode,
	start: number,
	add: (value: string, at: (i: number) => number) => void
): void {
	if (node.isLeaf) {
		add(leafText(node), () => start);
		return;
	}
	node.forEach((child, offset) => {
		const at = start + offset;
		if (child.isText) {
			add(child.text ?? '', (i) => at + i);
		} else {
			add(leafText(child), () => at);
		}
	});
}

// An atom such as a page link or an equation by its text, so a changed link reads as changed
function leafText(node: ProseNode): string {
	const fromSpec = node.type.spec.leafText?.(node);
	if (fromSpec != null && fromSpec !== '') {
		return fromSpec;
	}
	return `￼${JSON.stringify(node.attrs)}`;
}

// MARK: - Decorations

function toDecorations(marks: TPageMark[], schema: Schema): Decoration[] {
	return marks.map((mark) => {
		switch (mark.kind) {
			case 'inserted':
				return Decoration.inline(mark.from, mark.to, { nodeName: 'ins', class: INSERTED });
			case 'insertedBlock':
				return Decoration.node(mark.from, mark.to, { class: INSERTED_BLOCK });
			case 'removed':
				return Decoration.widget(mark.at, () => removedWords(mark.text), {
					side: -1,
					key: `removed:${mark.at}:${mark.text}`,
					ignoreSelection: true
				});
			case 'changed':
				return Decoration.widget(mark.at, () => changedLabel(mark.isInline), {
					side: -1,
					key: `changed:${mark.at}`,
					ignoreSelection: true
				});
			case 'removedBlocks':
				return Decoration.widget(mark.at, () => removedBlocks(mark.nodes, schema), {
					side: -1,
					key: `blocks:${mark.at}:${mark.nodes.length}`,
					ignoreSelection: true,
					stopEvent: () => true
				});
		}
	});
}

// Like a suggestion in a shared document: new words highlighted, removed words small and struck through
const INSERTED = 'bg-diff-add-emphasis rounded-sm no-underline box-decoration-clone';
const INSERTED_BLOCK = 'outline-diff-add/60 rounded-sm outline-2 outline-offset-2';
const REMOVED_WORDS =
	'text-diff-del decoration-diff-del/70 mr-[0.3em] text-[0.8em] line-through select-none';

function removedWords(text: string): HTMLElement {
	const del = document.createElement('del');
	del.className = REMOVED_WORDS;
	del.textContent = text.trim();
	return del;
}

function changedLabel(isInline: boolean): HTMLElement {
	const label = document.createElement(isInline ? 'span' : 'div');
	label.className = isInline ? CHANGED_LABEL : `${CHANGED_LABEL} mb-1 w-fit`;
	label.contentEditable = 'false';
	label.textContent = 'Changed';
	label.title = 'Its formatting, settings or kind changed. Markdown shows how.';
	return label;
}

// A quiet tag in the page's text, at its own size whatever the block's
const CHANGED_LABEL =
	'bg-secondary text-muted-foreground-1 mr-2 inline-block rounded px-1.5 align-middle text-[11px] leading-[18px] font-medium tracking-normal select-none';

/** "2 blocks removed", showing them struck through on a click */
function removedBlocks(nodes: ProseNode[], schema: Schema): HTMLElement {
	const root = document.createElement('div');
	root.contentEditable = 'false';
	root.className = 'my-1';
	const button = document.createElement('button');
	button.type = 'button';
	button.className = REMOVED_MARKER;
	button.setAttribute('aria-expanded', 'false');
	button.textContent = removedLabel(nodes.length);
	const body = document.createElement('div');
	body.hidden = true;
	body.className = REMOVED_BLOCKS;
	body.append(DOMSerializer.fromSchema(schema).serializeFragment(Fragment.fromArray(nodes)));
	button.addEventListener('click', () => {
		body.hidden = !body.hidden;
		button.setAttribute('aria-expanded', String(!body.hidden));
	});
	root.append(button, body);
	return root;
}

export function removedLabel(count: number): string {
	return count === 1 ? '1 block removed' : `${count} blocks removed`;
}

// A slim marker in the removal colour, quiet until hovered
export const REMOVED_MARKER =
	'text-diff-del/80 hover:text-diff-del focus-visible:outline-ring flex h-5 items-center gap-1.5 rounded-sm text-xs font-medium transition-colors duration-100 outline-none select-none before:size-1.5 before:rounded-full before:bg-current';
export const REMOVED_BLOCKS =
	'text-muted-foreground-1 decoration-diff-del/60 mt-1 line-through opacity-80';
