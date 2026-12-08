import { diffArrays, diffWordsWithSpace } from 'diff';
import { DOMSerializer, Fragment, type Node as ProseNode, type Schema } from 'prosemirror-model';
import { Decoration } from 'prosemirror-view';

/**
 * Marks a page part's changes against `before`, in the editor's own read-only rendering so the page keeps its exact
 * look: new words highlighted, removed words struck through beside them at the text's size, blocks that only changed their
 * formatting, settings or type labeled "Changed", and whole removed blocks as a slim marker that shows them on a
 * click. Both documents are the editor's reading of the part, so both sides read alike. The marks are decorations
 * on `after`.
 */
export function pageMarkDecorations(before: ProseNode, after: ProseNode): Decoration[] {
	return toDecorations(diffMarks(before, after), after.type.schema);
}

/**
 * What changed from one document to the other, by positions in `after`. Whole blocks removed from the page are
 * `removedBlocks`, a marker that shows them on a click; blocks removed from inside a block that stays, such as a
 * list item's nested items, are `removedLines`, shown struck through where they were.
 */
export type TPageMark =
	| { kind: 'inserted'; from: number; to: number }
	| { kind: 'insertedBlock'; from: number; to: number }
	| { kind: 'removed'; at: number; text: string }
	| { kind: 'changed'; at: number; isInline: boolean }
	| { kind: 'removedBlocks' | 'removedLines'; at: number; nodes: ProseNode[] };

/**
 * Lines up the two documents' top-level blocks, pairing a block with its edited self, or a block of the same kind
 * that takes its place, and marks each pair: words inside, or "Changed" when only its formatting, settings or type
 * changed. Blocks only `after` has are new, blocks only `before` has are removed. An empty line is neither, so a
 * bullet typed where the page had an empty line reads as new, not as that line changed.
 */
export function diffMarks(before: ProseNode, after: ProseNode): TPageMark[] {
	return alignMarks(topBlocks(before, 0), topBlocks(after, 0), after.content.size, 'removedBlocks');
}

/**
 * Marks two runs of sibling blocks, lined up. Removed blocks show as `removed` at the next block that stays, or at
 * `end`.
 */
function alignMarks(
	olds: TBlock[],
	news: TBlock[],
	end: number,
	removedKind: 'removedBlocks' | 'removedLines'
): TPageMark[] {
	const marks: TPageMark[] = [];
	let removed: ProseNode[] = [];
	let oi = 0;
	let ni = 0;
	// Removed blocks show where they were: before the next block that stays
	const endRemoved = (): void => {
		if (removed.length > 0) {
			marks.push({ kind: removedKind, at: news[ni]?.pos ?? end, nodes: removed });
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
				if (old == null || !isSameKind(old, block.node)) {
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

/**
 * A document's top-level blocks, or a group's, without empty lines, which the editor keeps for typing. `start` is
 * the position of the parent's content.
 */
function topBlocks(parent: ProseNode, start: number): TBlock[] {
	const blocks: TBlock[] = [];
	parent.forEach((node, offset) => {
		if (!isEmptyLine(node)) {
			blocks.push({ node, pos: start + offset });
		}
	});
	return blocks;
}

/**
 * An empty line: an empty text block, or a plain text block holding only one, as the editor reads a blank line.
 * An empty list item or to-do is a block the page shows, so it isn't one.
 */
function isEmptyLine(node: ProseNode): boolean {
	if (node.isTextblock) {
		return node.content.size === 0;
	}
	const line = node.firstChild;
	return (
		node.attrs['kind'] === 'text' &&
		node.childCount === 1 &&
		line != null &&
		line.isTextblock &&
		line.content.size === 0
	);
}

/** Blocks of one kind, a paragraph and a paragraph or a bullet and a bullet, which can take each other's place */
function isSameKind(a: ProseNode, b: ProseNode): boolean {
	return a.type === b.type && a.attrs['kind'] === b.attrs['kind'];
}

/** The blocks nested in a block, such as a list item's items, `null` when it holds none */
function nestedOf(block: ProseNode): ProseNode | null {
	const last = block.lastChild;
	return block.childCount > 1 && last != null && !last.isTextblock && !last.isLeaf ? last : null;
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

/**
 * Whether at least `share` of the longer text stays, about half by default, so the two are one block edited and
 * marking words inside it helps
 */
function isMostlyKept(before: string, after: string, share = 0.45): boolean {
	const kept = diffWordsWithSpace(before, after)
		.filter((w) => !w.added && !w.removed)
		.reduce((sum, w) => sum + w.value.trim().length, 0);
	return kept > 0 && kept >= Math.max(before.trim().length, after.trim().length) * share;
}

// A line keeping less than this share of its words reads as rewritten, its old words as one run
const REWRITTEN_BELOW = 0.3;

function insertedMarks(block: TBlock): TPageMark[] {
	const { text, pos } = textOf(block.node, block.pos + 1);
	const first = pos[0];
	const last = pos.at(-1);
	if (block.node.isLeaf) {
		return [{ kind: 'insertedBlock', from: block.pos, to: block.pos + block.node.nodeSize }];
	}
	// An empty block, such as a template's empty list items, has nothing to mark: outlined, neighbors overlapped
	if (first == null || last == null || text.trim() === '') {
		return [];
	}
	return [{ kind: 'inserted', from: first, to: last + 1 }];
}

/**
 * A block and its edited self: its words, and "Changed" when its formatting, settings or type changed. A block with
 * nested blocks has its own line marked, then its nested blocks lined up like the page's, so a removed nested item
 * shows as its own struck line in its place rather than as words joined onto its parent's.
 */
function pairMarks(old: ProseNode, now: TBlock): TPageMark[] {
	const oldNested = nestedOf(old);
	const newNested = nestedOf(now.node);
	const [oldLine, newLine] = [old.firstChild, now.node.firstChild];
	if ((oldNested == null && newNested == null) || oldLine == null || newLine == null) {
		return blockMarks(old, now);
	}
	const lineStart = now.pos + 1;
	const changed = old.type !== now.node.type || !sameAttrs(old, now.node);
	const lineMarks =
		textOf(oldLine, 0).text === textOf(newLine, lineStart + 1).text
			? []
			: wordMarks(textOf(oldLine, 0).text, textOf(newLine, lineStart + 1));
	// The nested blocks' content starts inside the group after the block's own line
	const groupPos = lineStart + newLine.nodeSize;
	const news = newNested == null ? [] : topBlocks(newNested, groupPos + 1);
	const olds = oldNested == null ? [] : topBlocks(oldNested, 0);
	const end = newNested == null ? groupPos : groupPos + 1 + newNested.content.size;
	return [
		...(changed ? [changedMark(now)] : []),
		...lineMarks,
		...alignMarks(olds, news, end, 'removedLines')
	];
}

/** A block without nested blocks and its edited self, marked as one text */
function blockMarks(old: ProseNode, now: TBlock): TPageMark[] {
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

/**
 * New words as ranges in the document, removed words where they were. A line rewritten rather than edited, keeping
 * less than about a third of its words, reads as its old words struck through as one run before its new ones, as a
 * suggestion that replaces a sentence does, rather than the two interleaved word by word.
 */
function wordMarks(before: string, after: TText): TPageMark[] {
	const marks: TPageMark[] = [];
	const end = (after.pos.at(-1) ?? 0) + 1;
	const at = (index: number): number => after.pos[index] ?? end;
	if (!isMostlyKept(before, after.text, REWRITTEN_BELOW)) {
		const old = before.replace(/\uFFFC\{[^\n]*?\}/g, '').replace(/\s*\n\s*/g, ' ');
		if (old.trim() !== '') {
			marks.push({ kind: 'removed', at: at(0), text: old });
		}
		if (after.text.trim() !== '') {
			marks.push({ kind: 'inserted', from: at(0), to: end });
		}
		return marks;
	}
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
			case 'removedLines':
				return Decoration.widget(mark.at, () => removedLines(mark.nodes), {
					side: -1,
					key: `lines:${mark.at}:${mark.nodes.map((n) => n.textContent).join('\n')}`,
					ignoreSelection: true
				});
		}
	});
}

/**
 * Nested blocks removed from a block that stays, each line struck through on its own, indented as deep as it was
 * nested and with its list marker, so a removed sub-item still reads as one
 */
function removedLines(nodes: ProseNode[]): HTMLElement {
	const root = document.createElement('div');
	root.contentEditable = 'false';
	root.setAttribute('aria-label', 'Removed');
	const add = (node: ProseNode, depth: number): void => {
		const line = node.firstChild;
		const text = line == null ? '' : textOf(line, 0).text.replace(/￼\{[^\n]*?\}/g, '');
		const row = document.createElement('del');
		row.className = REMOVED_LINE;
		row.style.paddingLeft = `${depth * 1.5}em`;
		row.textContent = `${listMarker(node)}${text}`;
		root.append(row);
		const nested = nestedOf(node);
		nested?.forEach((child) => add(child, depth + 1));
	};
	nodes.forEach((node) => add(node, 0));
	return root;
}

/** "• ", "☐ " or "1. " for a list item, by the block's kind */
function listMarker(node: ProseNode): string {
	const data = (node.attrs['data'] ?? {}) as Record<string, unknown>;
	switch (node.attrs['kind']) {
		case 'bullet':
			return '• ';
		case 'todo':
			return data['checked'] === true ? '☑ ' : '☐ ';
		case 'numbered':
			return `${typeof data['number'] === 'number' ? data['number'] : 1}. `;
		default:
			return '';
	}
}

// A removed line, struck through in the removal color, at the text's size so its nesting reads
const REMOVED_LINE =
	'text-error-ink decoration-error-ink/70 block line-through opacity-80 select-none';

// Like a suggestion in a shared document: new words highlighted, removed words struck through at the text's size, so
// a line keeps its height and its words their baseline
const INSERTED =
	'bg-success/20 dark:bg-success/32 rounded-(--radius-inline) no-underline box-decoration-clone';
const INSERTED_BLOCK = 'outline-success/60 rounded-(--radius-inline) outline-2 outline-offset-2';
const REMOVED_WORDS = 'text-error-ink decoration-error-ink/70 mr-[0.3em] line-through select-none';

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
	'bg-fill-subtle text-muted mr-2 inline-block rounded px-1.5 align-middle text-xs leading-4.5 font-medium tracking-normal select-none';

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

// A slim marker in the removal color, quiet until hovered
// size: a marker inline in page text, a small control's height
export const REMOVED_MARKER =
	'text-error-ink/80 hover:text-error-ink focus-visible:outline-ring flex h-5 items-center gap-1.5 rounded-(--radius-inline) text-xs font-medium transition-colors duration-100 outline-none select-none before:size-1.5 before:rounded-full before:bg-current';
export const REMOVED_BLOCKS = 'text-muted decoration-error-ink/60 mt-1 line-through opacity-80';
