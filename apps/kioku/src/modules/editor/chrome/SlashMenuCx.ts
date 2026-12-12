import { createState } from 'feature-state';
import { Fragment } from 'prosemirror-model';
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { toasts } from '@/components';
import { deviceRecord, isListOf, isString } from '@/environment';
import { isComposingKey } from '@/lib';
import { emptyBlock } from '../model/read';
import { blockAttrs, linkTo, nodeType, schema } from '../model/schema';
import { blockAround, newBlock, newHolding, turnInto } from '../ops/blocks';
import { newColumns } from '../ops/columns';
import type { BlockRegistry } from '../spec/registry';
import { hasLine, isCode, isTable, type TBlockAttrs, type TBlockDefinition } from '../spec/types';
import { setOpen } from '../state/view-state';
import { filterBlocks, type MenuCatalog, type TMenuEntry } from './catalog';
import type { TBlockChromeHost, TSubPageKind } from './chrome-host';
import { contentBounds, type TBox } from './placement';

const RECENT_COUNT = 4;
// Declared before the state, which reads it as the module loads
const RECENT_BLOCKS = deviceRecord<string[]>({
	name: 'recent-blocks',
	version: 1,
	is: isListOf(isString),
	fallback: []
});

/** The blocks last picked in the / menu on this device, newest first, which it suggests */
export const $recentBlocks = createState<string[]>(RECENT_BLOCKS.read().slice(0, RECENT_COUNT));

/**
 * The / menu's Suggested blocks: those used last, newest first, then the entries marked `suggested`, in that order,
 * up to `SUGGESTED_COUNT` and shown in the menu's order, so the first screen of the menu holds Quote and Callout
 * without scrolling
 */
export function suggestedBlocks(
	recent: readonly string[],
	entries: readonly TMenuEntry[]
): TMenuEntry[] {
	const byId = (id: string): TMenuEntry | null => entries.find((entry) => entry.id === id) ?? null;
	const used = recent.flatMap((id) => {
		const entry = byId(id);
		return entry != null ? [entry] : [];
	});
	const common = entries
		.filter((entry) => entry.suggested != null && !recent.includes(entry.id))
		.sort((a, b) => (a.suggested ?? 0) - (b.suggested ?? 0))
		.slice(0, Math.max(0, SUGGESTED_COUNT - used.length))
		.sort((a, b) => entries.indexOf(a) - entries.indexOf(b));
	return [...used, ...common];
}
// Suggested rows: six, so the menu's first screen also shows Basic blocks' first rows below them
const SUGGESTED_COUNT = 6;

function rememberBlock(id: string): void {
	const next = [id, ...$recentBlocks.get().filter((other) => other !== id)].slice(0, RECENT_COUNT);
	$recentBlocks.set(next);
	RECENT_BLOCKS.write(next);
}

/**
 * The / menu: typing `/` at the start of a line or after a space, or `+` in the gutter, opens it at the caret.
 * The text typed after it filters the blocks. Like Notion's, a block takes the place of an empty line and goes
 * below a line with text, which its "Turn into" row turns into the block instead. The blocks used last on this
 * device are suggested first. The editor keeps focus throughout, so the popup, `SlashMenu`, gets arrow keys and
 * Enter through `handleKeys`. It lists the specs through `MenuCatalog` and runs the picked entry through the spec
 * it came from, matched by its `/` menu id, such as `h2`.
 */
export class SlashMenuCx {
	readonly $menu = createState<TSlashMenu | null>(null);
	private editor: EditorView | null = null;
	private keyHandler: ((key: string) => boolean) | null = null;
	private misses: number | null = null;

	constructor(
		private readonly registry: BlockRegistry,
		private readonly menus: MenuCatalog,
		private readonly createSubPage?: TBlockChromeHost['createSubPage']
	) {}

	/** The blocks and inline entries the menu offers, in its order */
	catalog(): readonly TMenuEntry[] {
		return this.menus.entries;
	}

	/** Lets the popup take arrow keys and Enter while it shows; returns how to stop */
	handleKeys(onKey: (key: string) => boolean): () => void {
		this.keyHandler = onKey;
		return () => {
			if (this.keyHandler === onKey) {
				this.keyHandler = null;
			}
		};
	}

	/** Opens the menu on the empty line at `pos`, the position inside it, as `+` does */
	openAt(view: EditorView, pos: number): void {
		const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, pos));
		view.dispatch(tr.setMeta(SLASH_KEY, { from: pos, trigger: 'plus' } satisfies TAnchor));
		view.focus();
	}

	close(): void {
		const view = this.editor;
		if (view != null && SLASH_KEY.getState(view.state) != null) {
			view.dispatch(view.state.tr.setMeta(SLASH_KEY, null));
		}
	}

	/** Places the popup at the caret's line again, such as after the page scrolled */
	reposition(): void {
		const view = this.editor;
		const anchor = view != null ? SLASH_KEY.getState(view.state) : null;
		const menu = view != null && anchor != null ? readMenu(view, anchor) : null;
		if (menu != null) {
			this.$menu.set(menu);
		}
	}

	/** Runs an entry on the line the menu opened on: in place of an empty line, below a line with text, or turning it */
	run(block: TMenuEntry, isTurnInto = false): void {
		const view = this.editor;
		const menu = this.$menu.get();
		if (view == null || menu == null) {
			return;
		}
		rememberBlock(block.id);
		const tr = view.state.tr.delete(menu.from, menu.to).setMeta(SLASH_KEY, null);
		const line = blockAround(tr.doc, menu.from);
		const inline = this.menus.inline(block.id);
		if (inline != null) {
			const at = tr.mapping.map(menu.from);
			if ('subPage' in inline.insert) {
				view.dispatch(tr);
				this.makeSubPage(view, at, inline.insert.subPage);
				return;
			}
			if ('text' in inline.insert) {
				tr.insertText(inline.insert.text, at);
			} else {
				tr.insert(at, nodeType(inline.insert.node).create());
			}
			view.dispatch(tr.scrollIntoView());
			view.focus();
			return;
		}
		const found = this.registry.slash(block.id);
		if (line == null || found == null) {
			view.dispatch(tr);
			toasts.add({ title: `${block.label} can't be added here` });
			return;
		}
		const { spec, attrs, source } = found;
		if (found.makes != null && this.createSubPage != null) {
			// Made first, then shown where the menu was, such as Database - Inline's new database
			view.dispatch(tr);
			this.makeSubPage(view, tr.mapping.map(menu.from), found.makes, { spec, attrs });
			return;
		}
		const isEmptyLine =
			line.node.firstChild?.type.name === 'line' && line.node.firstChild.content.size === 0;
		if (spec.traits?.layout === 'columns') {
			// Columns take an empty line's place, else go below it, with the caret in the first column's line
			const row = newColumns(Number(attrs['count'] ?? 2), this.registry);
			const after = line.pos + line.node.nodeSize;
			const at = isEmptyLine ? line.pos : after;
			tr.replaceWith(at, isEmptyLine ? after : at, row);
			// Past the row's start, its line, its group's start, the column's start and line, its group, the text
			const caret = at + 1 + 2 + 1 + 1 + 2 + 1 + 2;
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
			view.focus();
			return;
		}
		if (spec.traits?.synced === true) {
			// A synced block takes an empty line's place, else goes below the line, holding an empty line with the caret;
			// its part gives it its anchor once it is written
			const made = newHolding(spec, [emptyBlock(this.registry.defaultBlock.id)]);
			const after = line.pos + line.node.nodeSize;
			const at = isEmptyLine ? line.pos : after;
			tr.replaceWith(at, isEmptyLine ? after : at, made);
			// Past its start, its empty line and its group's start, then the line's block and the line
			const caret = at + 1 + 2 + 1 + 1 + 1;
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
			view.focus();
			return;
		}
		const isText = hasLine(spec) || isCode(spec);
		if (
			isText &&
			(isEmptyLine || isTurnInto) &&
			turnInto(tr, line.pos, spec, attrs, this.registry)
		) {
			if (spec.traits?.open?.whenNew === true) {
				setOpen(tr, [line.pos], true);
			}
			const end = line.pos + 1 + (tr.doc.nodeAt(line.pos)?.child(0).nodeSize ?? 1) - 1;
			view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end)).scrollIntoView());
			view.focus();
			return;
		}
		// A block goes below a line with text; one without text, such as a divider, takes an empty line's place
		// and typing goes on in a line below it
		const settings = source == null ? undefined : Fragment.from(schema.text(source));
		const made = newBlock(spec, attrs, settings);
		const after = line.pos + line.node.nodeSize;
		const at = isEmptyLine && !isText ? line.pos : after;
		if (isEmptyLine && !isText) {
			tr.replaceWith(line.pos, after, [made, newBlock(this.registry.defaultBlock)]);
		} else {
			tr.insert(at, made);
		}
		if (spec.traits?.open?.whenNew === true) {
			setOpen(tr, [at], true);
		}
		// A table's caret goes into its first cell: inside the block, the table, the row and the cell
		const caret = isTable(spec) ? at + 4 : isText ? at + 2 : at + made.nodeSize + 2;
		if (!isText && !isEmptyLine) {
			tr.insert(at + made.nodeSize, newBlock(this.registry.defaultBlock));
		}
		view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
		view.focus();
	}

	/**
	 * Makes a page inside this one and links it as a line of its own, as Notion's Page does: in place of an empty text
	 * line, else below the line at `at`. The new page then opens with the caret in its title. An inline database is
	 * `block` instead, with the settings the host gives, in the same place.
	 */
	private makeSubPage(
		view: EditorView,
		at: number,
		kind: TSubPageKind,
		block?: { spec: TBlockDefinition; attrs: TBlockAttrs }
	): void {
		const create = this.createSubPage;
		if (create == null) {
			toasts.add({ title: `A ${kind === 'page' ? 'page' : 'database'} can't be made here` });
			return;
		}
		create((value) => {
			if (this.editor !== view) {
				return;
			}
			const tr = view.state.tr;
			const line = blockAround(tr.doc, Math.min(at, tr.doc.content.size));
			if (line == null) {
				return;
			}
			const first = line.node.firstChild;
			const isEmptyText =
				this.registry.isDefault(blockAttrs(line.node).kind) &&
				first?.type.name === 'line' &&
				first.content.size === 0;
			if (block != null) {
				const made = newBlock(block.spec, block.attrs, Fragment.from(schema.text(value)));
				const after = line.pos + line.node.nodeSize;
				// In an empty line's place, with a line below it, as a block without text goes in
				if (isEmptyText) {
					tr.replaceWith(line.pos, after, [made, newBlock(this.registry.defaultBlock)]);
				} else {
					tr.insert(after, made);
				}
				view.dispatch(tr);
				return;
			}
			const link = linkTo(value);
			if (link == null) {
				return;
			}
			const node = nodeType('wiki_link').create(link);
			if (isEmptyText) {
				// Inside the block and its line
				tr.insert(line.pos + 2, node);
			} else {
				tr.insert(
					line.pos + line.node.nodeSize,
					newBlock(this.registry.defaultBlock, {}, Fragment.from(node))
				);
			}
			view.dispatch(tr);
		}, kind);
	}

	plugin(): Plugin {
		return new Plugin<TAnchor | null>({
			key: SLASH_KEY,
			state: {
				init: () => null,
				apply: (tr, anchor) => {
					const meta = tr.getMeta(SLASH_KEY) as TAnchor | null | undefined;
					if (meta !== undefined) {
						return meta;
					}
					return anchor == null ? null : { ...anchor, from: tr.mapping.map(anchor.from, -1) };
				}
			},
			view: (view) => {
				this.editor = view;
				return {
					update: (next) => this.follow(next),
					destroy: () => {
						if (this.editor === view) {
							this.editor = null;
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
					view.dispatch(
						view.state.tr
							.insertText(text, from, to)
							.setMeta(SLASH_KEY, { from, trigger: 'slash' } satisfies TAnchor)
					);
					return true;
				},
				decorations: (state) => decorations(state),
				attributes: (state): Record<string, string> =>
					SLASH_KEY.getState(state) != null ? { class: 'kioku-slash-open' } : {},
				handleDOMEvents: {
					keydown: (view, event) => {
						if (this.$menu.get() == null || isComposingKey(event, view)) {
							return false;
						}
						if (event.key === 'Escape') {
							event.preventDefault();
							this.close();
							return true;
						}
						const isHandled = this.keyHandler?.(event.key) === true;
						if (isHandled) {
							event.preventDefault();
						}
						return isHandled;
					}
				}
			}
		});
	}

	private follow(view: EditorView): void {
		const anchor = SLASH_KEY.getState(view.state);
		const menu = anchor != null ? readMenu(view, anchor) : null;
		if (menu == null) {
			this.misses = null;
			this.$menu.set(null);
			if (anchor != null) {
				queueMicrotask(() => this.close());
			}
			return;
		}
		if (filterBlocks(menu.query, this.menus.entries).length > 0) {
			this.misses = null;
		} else {
			this.misses ??= menu.query.length;
			// Like Notion: a few characters past the last match close the menu and leave the text
			if (menu.query.length - this.misses >= 3) {
				this.$menu.set(null);
				queueMicrotask(() => this.close());
				return;
			}
		}
		this.$menu.set(menu);
	}
}

interface TAnchor {
	from: number;
	trigger: 'slash' | 'plus';
}

export interface TSlashMenu {
	/** Text typed after the slash, or on the empty line `+` made */
	query: string;
	trigger: TAnchor['trigger'];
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

const SLASH_KEY = new PluginKey<TAnchor | null>('kioku-slash-menu');

function canOpen(state: EditorState, pos: number): boolean {
	const $pos = state.doc.resolve(pos);
	if ($pos.parent.type.name !== 'line') {
		return false;
	}
	if ($pos.marks().some((mark) => mark.type.name === 'code')) {
		return false;
	}
	const before = $pos.parent.textBetween(Math.max(0, $pos.parentOffset - 1), $pos.parentOffset);
	return before === '' || /\s/.test(before);
}

function readMenu(view: EditorView, anchor: TAnchor): TSlashMenu | null {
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
	const lineText = $anchor.parent.textContent;
	const before = lineText.slice(0, anchor.from - $anchor.start());
	const after = lineText.slice($head.pos - $anchor.start());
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

/** The gray pill around the slash and query, with Notion's hint while nothing is typed yet */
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
				class: isEmpty ? 'kioku-query-pill kioku-query-pill-open' : 'kioku-query-pill'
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
