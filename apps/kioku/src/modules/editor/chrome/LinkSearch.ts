import { createState } from 'feature-state';
import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { isComposingKey } from '@/lib';
import { linkTo } from '../model/schema';
import { findLinkQuery, findLinkText, type TLinkQuery, type TLinkSearch } from './link-query';

/**
 * The page search typing `[[` opens, the mention menu typing `@` opens, and the emoji typing `:` and a name suggest.
 * The page's popup lists pages and dates through `TLinkSearch`; picking one replaces the typed text with a page link or
 * a date mention. Arrow keys, Enter and Escape reach the popup while it shows.
 */
export class LinkSearch implements TLinkSearch {
	readonly $query = createState<TLinkQuery | null>(null);
	private onKey: ((key: string) => boolean) | null = null;
	private view: EditorView | null = null;
	// The position after the space a pick put after its link or mention, until the next change
	private spaceEnd: number | null = null;

	handleKeys(onKey: (key: string) => boolean): () => void {
		this.onKey = onKey;
		return () => {
			if (this.onKey === onKey) {
				this.onKey = null;
			}
		};
	}

	/** Puts a link to the page `value` names, or a mention of the day `value`, `null` for a template's Today */
	pick(node: 'wiki_link' | 'date_mention', value: string | null): void {
		const view = this.view;
		const query = this.$query.get();
		if (view == null || query == null) {
			return;
		}
		const link = node === 'wiki_link' && value != null ? linkTo(value) : null;
		// The editor's own node types, the text's or a title's
		const { nodes } = view.state.schema;
		const made =
			node === 'date_mention'
				? nodes['date']?.create({ start: value, end: null })
				: link != null
					? nodes['wiki_link']?.create(link)
					: null;
		if (made == null) {
			return;
		}
		const tr = view.state.tr.replaceWith(query.from, query.to, made).insertText(' ');
		view.dispatch(tr);
		this.spaceEnd = tr.selection.from;
		view.focus();
		this.$query.set(null);
	}

	pickText(text: string): void {
		const view = this.view;
		const query = this.$query.get();
		if (view == null || query == null) {
			return;
		}
		view.dispatch(view.state.tr.insertText(text, query.from, query.to));
		view.focus();
		this.$query.set(null);
	}

	close(): void {
		this.$query.set(null);
	}

	setMarked(isMarked: boolean): void {
		const view = this.view;
		if (view != null && (LINK_SEARCH_KEY.getState(view.state) ?? false) !== isMarked) {
			view.dispatch(view.state.tr.setMeta(LINK_SEARCH_KEY, isMarked));
		}
	}

	plugin(): Plugin {
		return new Plugin<boolean>({
			key: LINK_SEARCH_KEY,
			// Whether the typed text is on the pill, which the popup says
			state: {
				init: () => false,
				apply: (tr, isMarked) => (tr.getMeta(LINK_SEARCH_KEY) as boolean | undefined) ?? isMarked
			},
			view: (view) => {
				this.view = view;
				return {
					update: (next, before) => {
						const isMoved =
							next.state.doc !== before.doc || !next.state.selection.eq(before.selection);
						if (isMoved && next.state.selection.from !== this.spaceEnd) {
							this.spaceEnd = null;
						}
						// Only as the text or the caret changes, so a search Escape closed stays closed
						if (isMoved) {
							this.$query.set(findLinkQuery(next.state, next));
						}
					},
					destroy: () => {
						if (this.view === view) {
							this.view = null;
							this.$query.set(null);
						}
					}
				};
			},
			props: {
				decorations: pill,
				// A space typed right after a pick's own space takes its place, so " at 7" after a mention reads once
				handleTextInput: (view, from, to, text) => {
					const isAfterPick = from === to && from === this.spaceEnd && text.startsWith(' ');
					this.spaceEnd = null;
					if (!isAfterPick) {
						return false;
					}
					const rest = text.slice(1);
					if (rest !== '') {
						view.dispatch(view.state.tr.insertText(rest, from));
					}
					return true;
				},
				// A DOM handler runs before every plugin's keymap, so Enter picks a page instead of splitting
				handleDOMEvents: {
					keydown: (view, event) => {
						if (this.$query.get() == null || this.onKey == null || isComposingKey(event, view)) {
							return false;
						}
						const isHandled = this.onKey(event.key);
						if (isHandled && event.key === 'Escape') {
							this.close();
						}
						if (isHandled) {
							event.preventDefault();
						}
						return isHandled;
					}
				}
			}
		});
	}
}

const LINK_SEARCH_KEY = new PluginKey<boolean>('kioku-link-search');

/** The `/` menu's gray pill around the typed `[[` or `@` and its query */
function pill(state: EditorState): DecorationSet | null {
	const found = LINK_SEARCH_KEY.getState(state) === true ? findLinkText(state) : null;
	if (found == null) {
		return null;
	}
	return DecorationSet.create(state.doc, [
		Decoration.inline(found.from, found.to, { class: 'kioku-query-pill' })
	]);
}
