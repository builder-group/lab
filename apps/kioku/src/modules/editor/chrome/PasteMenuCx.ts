import { createState } from 'feature-state';
import { closeHistory } from 'prosemirror-history';
import { Plugin, PluginKey, TextSelection, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { AtSignIcon, Link2Icon, type TIcon } from '@/components';
import { markType, nodeType, schema } from '../model/schema';
import { blockAround, newBlock } from '../ops/blocks';
import type { BlockRegistry } from '../spec/registry';
import type { TBlockDefinition } from '../spec/types';
import { contentBounds, type TBox } from './placement';

/**
 * Notion's "Paste as" menu: a web address pasted alone on an empty line goes in as a link at once, and this menu
 * opens under it. Mention, the first row, turns the link's text into the page's title; URL keeps the link; then a
 * row for each block made from an address, Bookmark and, for a site it can show, Embed. Escape, a click elsewhere or
 * typing on keeps the link, as URL does. The editor keeps focus, so arrow keys and Enter come through the plugin.
 */
export class PasteMenuCx {
	readonly $menu = createState<TPasteMenu | null>(null);
	private editor: EditorView | null = null;
	private mentions = 0;

	constructor(
		private readonly registry: BlockRegistry,
		/** The page's title at `url`, `null` when it says none; left out, there is no Mention */
		private readonly linkTitle?: (url: string) => Promise<string | null>
	) {}

	/** Opens the menu for the link from `from` to `to`, just pasted */
	open(from: number, to: number, url: string): void {
		const view = this.editor;
		if (view == null || this.rows(url).length < 2) {
			return;
		}
		view.dispatch(view.state.tr.setMeta(PASTE_KEY, { menu: { from, to, url, index: 0 } }));
	}

	close(): void {
		const view = this.editor;
		if (view != null && menuOf(view.state) != null) {
			view.dispatch(view.state.tr.setMeta(PASTE_KEY, { menu: null }));
		}
	}

	/** Highlights the row at `index`, as the pointer over it does */
	highlight(index: number): void {
		const view = this.editor;
		const anchor = view != null ? menuOf(view.state) : null;
		if (view != null && anchor != null && anchor.index !== index) {
			view.dispatch(view.state.tr.setMeta(PASTE_KEY, { menu: { ...anchor, index } }));
		}
	}

	/** Places the menu under the link again, such as after the page scrolled */
	reposition(): void {
		const view = this.editor;
		if (view != null) {
			this.follow(view);
		}
	}

	/** Runs the row at `index` on the link the menu opened for */
	pick(index: number): void {
		const view = this.editor;
		const anchor = view != null ? menuOf(view.state) : null;
		const row = anchor != null ? this.rows(anchor.url)[index] : null;
		if (view == null || anchor == null || row == null) {
			return;
		}
		if (row.id === 'mention') {
			const id = ++this.mentions;
			view.dispatch(view.state.tr.setMeta(PASTE_KEY, { menu: null, fetch: { ...anchor, id } }));
			void this.mention(anchor.url, id);
		} else {
			view.dispatch(view.state.tr.setMeta(PASTE_KEY, { menu: null }));
		}
		if (row.spec != null) {
			this.makeBlock(view, anchor, row.spec);
		}
		view.focus();
	}

	plugin(): Plugin {
		return new Plugin<TPasteState>({
			key: PASTE_KEY,
			state: {
				init: () => ({ menu: null, fetching: [] }),
				apply: (tr, state) => {
					const meta = tr.getMeta(PASTE_KEY) as TPasteMeta | undefined;
					// Links whose title is on its way move with the edits made meanwhile, and go when deleted
					const fetching = state.fetching.flatMap((link) => {
						const from = tr.mapping.mapResult(link.from, 1);
						const to = tr.mapping.mapResult(link.to, -1);
						return from.deleted || to.deleted || meta?.done === link.id
							? []
							: [{ ...link, from: from.pos, to: to.pos }];
					});
					if (meta?.fetch != null) {
						fetching.push(meta.fetch);
					}
					// Typing on, or the caret going elsewhere, keeps the link as it is
					const isMoved = tr.docChanged || tr.selectionSet;
					const menu =
						meta != null && 'menu' in meta ? (meta.menu ?? null) : isMoved ? null : state.menu;
					return { menu, fetching };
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
				handleDOMEvents: {
					keydown: (view, event) => {
						const anchor = menuOf(view.state);
						if (anchor == null || event.isComposing) {
							return false;
						}
						const count = this.rows(anchor.url).length;
						if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
							event.preventDefault();
							const step = event.key === 'ArrowDown' ? 1 : -1;
							this.highlight((anchor.index + step + count) % count);
							return true;
						}
						if (event.key === 'Enter' || event.key === 'Tab') {
							event.preventDefault();
							this.pick(anchor.index);
							return true;
						}
						if (event.key === 'Escape') {
							event.preventDefault();
							this.close();
							return true;
						}
						return false;
					},
					blur: () => {
						// A click on the menu keeps the focus, see `PasteMenu`; anywhere else it closes
						this.close();
						return false;
					}
				}
			}
		});
	}

	/** The menu's rows for `url`: Mention and URL, then the blocks that can be made from it */
	rows(url: string): TPasteRow[] {
		const blocks = this.registry.specs.flatMap((spec): TPasteRow[] => {
			const label = spec.fromUrl?.label(url) ?? null;
			return label != null ? [{ id: spec.id, label, icon: spec.icon, spec }] : [];
		});
		return [
			...(this.linkTitle != null
				? [{ id: 'mention', label: 'Mention', icon: AtSignIcon, spec: null }]
				: []),
			{ id: 'url', label: 'URL', icon: Link2Icon, spec: null },
			...blocks
		];
	}

	private follow(view: EditorView): void {
		const anchor = menuOf(view.state);
		if (anchor == null || anchor.to > view.state.doc.content.size) {
			this.$menu.set(null);
			return;
		}
		const start = view.coordsAtPos(anchor.from);
		const end = view.coordsAtPos(anchor.to);
		this.$menu.set({
			rows: this.rows(anchor.url),
			index: anchor.index,
			top: start.top,
			bottom: end.bottom,
			left: start.left,
			bounds: contentBounds(view.dom)
		});
	}

	/** Puts the page's title in place of the link's text once it is fetched; nothing changes when it has none */
	private async mention(url: string, id: number): Promise<void> {
		let title: string | null = null;
		try {
			title = (await this.linkTitle?.(url)) ?? null;
		} catch {
			// Stays the address, as Notion's does when a page can't be read
		}
		const view = this.editor;
		const link =
			view != null ? PASTE_KEY.getState(view.state)?.fetching.find((l) => l.id === id) : null;
		if (view == null || link == null) {
			return;
		}
		const tr = view.state.tr.setMeta(PASTE_KEY, { done: id });
		const linkType = markType('link');
		const marks = view.state.doc.resolve(link.from + 1).marks();
		const isStill =
			view.state.doc.textBetween(link.from, link.to) === url &&
			marks.some((mark) => mark.type === linkType && mark.attrs['url'] === url);
		const text = title?.trim() ?? '';
		if (isStill && text !== '') {
			closeHistory(tr);
			const kept = marks.filter((mark) => mark.type !== linkType);
			tr.replaceWith(
				link.from,
				link.to,
				schema.text(text, [...kept, linkType.create({ url, autolink: false })])
			);
		}
		view.dispatch(tr);
	}

	/** Puts a block made from the link in place of its line, with an empty line below it for the typing to go on */
	private makeBlock(view: EditorView, anchor: TAnchor, spec: TBlockDefinition): void {
		const tr = view.state.tr;
		const line = blockAround(tr.doc, anchor.from);
		if (line == null || spec.fromUrl == null) {
			return;
		}
		const made = newBlock(spec);
		const atom = nodeType('atom').create({ text: spec.fromUrl.source(anchor.url) });
		const block = made.copy(made.content.replaceChild(0, atom));
		const after = line.pos + line.node.nodeSize;
		// Its own step, so Undo gives the link back rather than the line before the paste
		closeHistory(tr);
		tr.replaceWith(line.pos, after, [block, newBlock(this.registry.require('text'))]);
		const caret = line.pos + block.nodeSize + 2;
		view.dispatch(tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView());
	}
}

/** The menu as its popup shows it */
export interface TPasteMenu {
	rows: TPasteRow[];
	/** The highlighted row */
	index: number;
	/** The link's line, in viewport coordinates */
	top: number;
	bottom: number;
	left: number;
	bounds: TBox;
}

export interface TPasteRow {
	/** `mention`, `url` or the id of the block it makes */
	id: string;
	label: string;
	icon: TIcon;
	spec: TBlockDefinition | null;
}

interface TAnchor {
	from: number;
	to: number;
	url: string;
	index: number;
}

interface TPasteState {
	menu: TAnchor | null;
	/** Links picked as mentions, whose titles are being fetched */
	fetching: TFetching[];
}

interface TFetching {
	id: number;
	from: number;
	to: number;
	url: string;
}

interface TPasteMeta {
	menu?: TAnchor | null;
	fetch?: TFetching;
	/** The mention whose title arrived */
	done?: number;
}

const PASTE_KEY = new PluginKey<TPasteState>('kioku-paste-menu');

function menuOf(state: EditorState): TAnchor | null {
	return PASTE_KEY.getState(state)?.menu ?? null;
}
