import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx';
import { Fragment } from '@milkdown/kit/prose/model';
import {
	Plugin,
	PluginKey,
	Selection,
	TextSelection,
	type EditorState
} from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { createState } from 'feature-state';
import { BLOCKS, blockSpecById, filterBlocks } from '../../registry';
import type { TBlockSpec } from '../../types';
import { blockAround, blockParts, insertBlocks, replaceBlock } from './block-ops';
import { contentBounds, type TBox } from './placement';

/** The blocks last picked in the / menu on this device, newest first, which it suggests */
export const $recentBlocks = createState<string[]>(readRecentBlocks());

const RECENT_KEY = 'kioku:recent-blocks';
const RECENT_COUNT = 4;

/**
 * The / menu's Suggested blocks: those used last, newest first, then common blocks up to `SUGGESTED_COUNT` in the
 * menu's order, so the first screen of the menu holds Quote and Callout without scrolling
 */
export function suggestedBlocks(
	recent: readonly string[],
	blocks: readonly TBlockSpec[] = BLOCKS
): TBlockSpec[] {
	const byId = (id: string): TBlockSpec | null =>
		blocks === BLOCKS ? blockSpecById(id) : (blocks.find((block) => block.id === id) ?? null);
	const used = recent.flatMap((id) => {
		const block = byId(id);
		return block?.menu != null ? [block] : [];
	});
	const common = COMMON_BLOCKS.filter((id) => !recent.includes(id))
		.slice(0, Math.max(0, SUGGESTED_COUNT - used.length))
		.flatMap((id) => byId(id) ?? [])
		.sort((a, b) => blocks.indexOf(a) - blocks.indexOf(b));
	return [...used, ...common];
}

// The blocks people reach for most after text, in the order they fill Suggested
const COMMON_BLOCKS = ['quote', 'callout', 'h1', 'todo', 'bullet', 'h2'];
// Suggested rows: with the footer, six fit the menu's 320px and leave the next group's heading in view
const SUGGESTED_COUNT = 6;

function rememberBlock(id: string): void {
	const next = [id, ...$recentBlocks.get().filter((other) => other !== id)].slice(0, RECENT_COUNT);
	$recentBlocks.set(next);
	try {
		localStorage.setItem(RECENT_KEY, JSON.stringify(next));
	} catch {
		// Not kept when storage is unavailable
	}
}

function readRecentBlocks(): string[] {
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
		return Array.isArray(stored)
			? stored.filter((id): id is string => typeof id === 'string').slice(0, RECENT_COUNT)
			: [];
	} catch {
		return [];
	}
}

/**
 * The / menu: typing `/` at the start of a line or after a space, or `+` in the gutter, opens it at the caret.
 * The text typed after it filters the blocks. Like Notion's, a block takes the place of an empty line and goes
 * below a line with text, which its "Turn into" row turns into the block instead. The blocks used last on this
 * device are suggested first. The editor keeps focus throughout, so the popup gets arrow keys and Enter through
 * `handleKeys`.
 */
export class SlashMenuCx {
	readonly $menu = createState<TSlashMenu | null>(null);
	private view: EditorView | null = null;
	private ctx: Ctx | null = null;
	private onKey: ((key: string) => boolean) | null = null;
	// Characters typed since the query last matched a block; the menu closes after a few
	private missedFrom: number | null = null;

	/** The blocks and inline entries the menu offers, in its order */
	catalog(): readonly TBlockSpec[] {
		return BLOCKS;
	}

	/** Lets the popup take arrow keys and Enter while it shows; returns how to stop */
	handleKeys(onKey: (key: string) => boolean): () => void {
		this.onKey = onKey;
		return () => {
			if (this.onKey === onKey) {
				this.onKey = null;
			}
		};
	}

	/** Opens the menu on the empty line at `pos`, the position inside it, as `+` does */
	openAt(view: EditorView, pos: number): void {
		const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, pos));
		view.dispatch(tr.setMeta(SLASH_KEY, { from: pos, trigger: 'plus' } satisfies TSlashAnchor));
		view.focus();
	}

	close(): void {
		const view = this.view;
		if (view != null && SLASH_KEY.getState(view.state) != null) {
			view.dispatch(view.state.tr.setMeta(SLASH_KEY, null));
		}
	}

	/**
	 * Runs a block from the menu on the line it was opened on: in place of an empty line, below a line with text,
	 * or with `isTurnInto` turning that line into the block
	 */
	run(block: TBlockSpec, isTurnInto = false): void {
		const view = this.view;
		const ctx = this.ctx;
		const menu = this.$menu.get();
		if (view == null || ctx == null || menu == null) {
			return;
		}
		rememberBlock(block.id);
		const tr = view.state.tr.delete(menu.from, menu.to).setMeta(SLASH_KEY, null);
		const schema = tr.doc.type.schema;
		const line = blockAround(tr.doc, menu.from);
		if (line == null) {
			return;
		}
		if (block.run != null) {
			view.dispatch(tr);
			block.run(view);
			view.focus();
			return;
		}
		const isEmptyLine = line.node.isTextblock && line.node.content.size === 0;
		const parts = blockParts(line.node, schema);
		const emptyLine = schema.nodes['paragraph']?.create();
		// A block with text goes below a line with text, built from an empty line
		const built =
			block.turnInto == null || parts == null
				? null
				: isEmptyLine || isTurnInto
					? block.turnInto(parts, schema)
					: emptyLine != null
						? block.turnInto({ node: emptyLine, line: Fragment.empty, body: [], text: '' }, schema)
						: null;
		if (built != null && !isEmptyLine && !isTurnInto) {
			const range = insertBlocks(tr, line.pos + line.node.nodeSize, built);
			tr.setSelection(Selection.near(tr.doc.resolve(endOfFirstLine(tr.doc, range.from))));
			view.dispatch(tr.scrollIntoView());
			view.focus();
			return;
		}
		if (built != null) {
			const range = replaceBlock(tr, line.pos, built);
			if (range != null) {
				tr.setSelection(Selection.near(tr.doc.resolve(endOfFirstLine(tr.doc, range.from))));
			}
			view.dispatch(tr.scrollIntoView());
			view.focus();
			return;
		}
		const node = block.create?.({ schema, ctx });
		if (node == null) {
			view.dispatch(tr);
			return;
		}
		// A new block takes the place of an empty line, or goes below a line with text
		const at = line.pos + (isEmptyLine ? 0 : line.node.nodeSize);
		if (isEmptyLine) {
			tr.delete(line.pos, line.pos + line.node.nodeSize);
		}
		const range = insertBlocks(tr, at, [node]);
		// Like Notion, typing goes on in a line below a block that holds no text
		const after = tr.doc.resolve(range.to).nodeAfter;
		const paragraph = schema.nodes['paragraph'];
		if (node.isLeaf && paragraph != null && after?.isTextblock !== true) {
			tr.insert(range.to, paragraph.create());
		}
		const target = node.isLeaf ? range.to + 1 : range.from + 1;
		tr.setSelection(Selection.near(tr.doc.resolve(Math.min(target, tr.doc.content.size))));
		view.dispatch(tr.scrollIntoView());
		view.focus();
	}

	plugin(): MilkdownPlugin {
		return $prose(
			(ctx) =>
				new Plugin<TSlashAnchor | null>({
					key: SLASH_KEY,
					state: {
						init: () => null,
						apply: (tr, anchor) => {
							const meta = tr.getMeta(SLASH_KEY) as TSlashAnchor | null | undefined;
							if (meta !== undefined) {
								return meta;
							}
							// Text typed at the anchor goes after it, into the query
							return anchor == null ? null : { ...anchor, from: tr.mapping.map(anchor.from, -1) };
						}
					},
					view: (view) => {
						this.view = view;
						this.ctx = ctx;
						return {
							update: (next) => this.sync(next),
							// An editor created twice, as React's strict mode does, may be destroyed after the next one
							destroy: () => {
								if (this.view === view) {
									this.view = null;
									this.$menu.set(null);
								}
							}
						};
					},
					props: {
						handleTextInput: (view, from, to, text) => {
							if (text !== '/' || !canOpen(view.state, from)) {
								return false;
							}
							const tr = view.state.tr.insertText(text, from, to);
							view.dispatch(
								tr.setMeta(SLASH_KEY, { from, trigger: 'slash' } satisfies TSlashAnchor)
							);
							return true;
						},
						decorations: (state) => decorations(state),
						attributes: (state): Record<string, string> =>
							SLASH_KEY.getState(state) != null ? { class: 'kioku-slash-open' } : {},
						// A DOM handler runs before every plugin's keymap, so Enter picks a block instead of splitting
						handleDOMEvents: {
							keydown: (_view, event) => {
								if (this.$menu.get() == null) {
									return false;
								}
								if (event.key === 'Escape') {
									event.preventDefault();
									this.close();
									return true;
								}
								const isHandled = this.onKey?.(event.key) === true;
								if (isHandled) {
									event.preventDefault();
								}
								return isHandled;
							}
						}
					}
				})
		);
	}

	/** Places the popup at the caret's line again, such as after the page scrolled */
	reposition(): void {
		const view = this.view;
		const anchor = view != null ? SLASH_KEY.getState(view.state) : null;
		const menu = view != null && anchor != null ? readMenu(view, anchor) : null;
		if (menu != null) {
			this.$menu.set(menu);
		}
	}

	/** Reads what was typed after the anchor, and closes the menu when the caret left it or nothing matches */
	private sync(view: EditorView): void {
		const anchor = SLASH_KEY.getState(view.state);
		const menu = anchor != null ? readMenu(view, anchor) : null;
		if (menu == null) {
			this.missedFrom = null;
			this.$menu.set(null);
			if (anchor != null) {
				queueMicrotask(() => this.close());
			}
			return;
		}
		if (filterBlocks(menu.query).length > 0) {
			this.missedFrom = null;
		} else {
			this.missedFrom ??= menu.query.length;
			// Like Notion: a few characters past the last match close the menu and leave the text
			if (menu.query.length - this.missedFrom >= 3) {
				this.$menu.set(null);
				queueMicrotask(() => this.close());
				return;
			}
		}
		this.$menu.set(menu);
	}
}

export interface TSlashMenu {
	/** Text typed after the slash, or on the empty line `+` made */
	query: string;
	trigger: TSlashTrigger;
	/** The text the menu replaces: the slash and the query */
	from: number;
	to: number;
	/** The line holds text besides the slash and query, so blocks go below it and Turn into rows show */
	hasText: boolean;
	/** The caret's line on screen, in viewport coordinates, to place the popup */
	left: number;
	top: number;
	bottom: number;
	/** The content area the popup stays inside */
	bounds: TBox;
}

type TSlashTrigger = 'slash' | 'plus';

interface TSlashAnchor {
	/** The slash's position, or the start of the line `+` opened the menu on */
	from: number;
	trigger: TSlashTrigger;
}

const SLASH_KEY = new PluginKey<TSlashAnchor | null>('kioku-slash-menu');

function canOpen(state: EditorState, pos: number): boolean {
	const $pos = state.doc.resolve(pos);
	if (!$pos.parent.isTextblock || $pos.parent.type.spec.code === true) {
		return false;
	}
	if ($pos.marks().some((mark) => mark.type.spec.code === true)) {
		return false;
	}
	const before = $pos.parent.textBetween(Math.max(0, $pos.parentOffset - 1), $pos.parentOffset);
	return before === '' || /\s/.test(before);
}

function readMenu(view: EditorView, anchor: TSlashAnchor): TSlashMenu | null {
	const { selection, doc } = view.state;
	if (!selection.empty || anchor.from > doc.content.size) {
		return null;
	}
	const { $head } = selection;
	const $anchor = doc.resolve(anchor.from);
	if ($head.parent !== $anchor.parent) {
		return null;
	}
	const start = anchor.trigger === 'slash' ? anchor.from + 1 : anchor.from;
	if ($head.pos < start) {
		return null;
	}
	if (anchor.trigger === 'slash' && doc.textBetween(anchor.from, start) !== '/') {
		return null;
	}
	const query = doc.textBetween(start, $head.pos, '\n', ' ');
	if (query.startsWith(' ') || query.includes('\n')) {
		return null;
	}
	const coords = view.coordsAtPos(anchor.from);
	const $from = doc.resolve(anchor.from);
	const lineText = $from.parent.textContent;
	const before = lineText.slice(0, anchor.from - $from.start());
	const after = lineText.slice($head.pos - $from.start());
	return {
		query,
		trigger: anchor.trigger,
		hasText: `${before}${after}`.trim() !== '',
		from: anchor.from,
		to: $head.pos,
		left: coords.left,
		top: coords.top,
		bottom: coords.bottom,
		bounds: contentBounds(view.dom)
	};
}

/** The grey pill around the slash and query, with Notion's hint while nothing is typed yet */
function decorations(state: EditorState): DecorationSet | null {
	const anchor = SLASH_KEY.getState(state);
	if (anchor == null || !state.selection.empty || anchor.from > state.doc.content.size) {
		return null;
	}
	const head = state.selection.head;
	const start = anchor.trigger === 'slash' ? anchor.from + 1 : anchor.from;
	if (head < start || state.doc.resolve(anchor.from).parent !== state.selection.$head.parent) {
		return null;
	}
	const items: Decoration[] = [];
	const isEmpty = head === start;
	if (head > anchor.from) {
		items.push(
			Decoration.inline(anchor.from, head, {
				class: isEmpty ? 'kioku-slash-pill kioku-slash-pill-open' : 'kioku-slash-pill'
			})
		);
	}
	if (isEmpty) {
		const hint = anchor.trigger === 'slash' ? 'Type to search' : 'Type to filter…';
		items.push(
			Decoration.widget(
				head,
				() => {
					const span = document.createElement('span');
					span.className =
						anchor.trigger === 'slash'
							? 'kioku-slash-hint'
							: 'kioku-slash-hint kioku-slash-hint-alone';
					span.textContent = hint;
					return span;
				},
				{ side: 1, key: `slash-hint-${anchor.trigger}` }
			)
		);
	}
	return DecorationSet.create(state.doc, items);
}

/** The end of the first line in the blocks from `pos`, for the caret after Turn into */
function endOfFirstLine(doc: EditorState['doc'], pos: number): number {
	let end = pos;
	doc.nodesBetween(pos, doc.content.size, (node, nodePos) => {
		if (end !== pos) {
			return false;
		}
		if (node.isTextblock) {
			end = nodePos + 1 + node.content.size;
			return false;
		}
		return true;
	});
	return end;
}
