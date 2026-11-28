import { Plugin, PluginKey, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';
import { createState } from 'feature-state';
import { contentBounds, type TBox } from '../../blocks';

/*
 * The page search typing `[[` opens, and the mention menu typing `@` opens. Picking a page replaces the typed text
 * with a page link, the inline node in `blocks/inline/wikilink`; picking a date with a date mention, in
 * `blocks/inline/date-mention`.
 */

export interface TLinkQuery {
	/** `[[` for a page link, `@` for a mention of a page or a date */
	trigger: '[[' | '@';
	/** Text typed after the trigger */
	query: string;
	from: number;
	to: number;
	/** The line of the `[[`, in viewport coordinates, and the content area the popup stays inside */
	left: number;
	top: number;
	bottom: number;
	bounds: TBox;
}

/**
 * The `[[` page search and `@` menu: the editor reports what is typed, the React popup lists pages and dates, and
 * arrow keys, Enter and Escape reach the popup through `onKey` while it shows
 */
export class LinkSearch {
	readonly $query = createState<TLinkQuery | null>(null);
	private onKey: ((key: string) => boolean) | null = null;
	private view: EditorView | null = null;

	/** Lets the popup take arrow keys and Enter while it shows; returns how to stop */
	handleKeys(onKey: (key: string) => boolean): () => void {
		this.onKey = onKey;
		return () => {
			if (this.onKey === onKey) {
				this.onKey = null;
			}
		};
	}

	/** Replaces the typed text with a page link or a date mention */
	pick(node: 'wiki_link' | 'date_mention', value: string): void {
		const view = this.view;
		const query = this.$query.get();
		if (view == null || query == null) {
			return;
		}
		const type = view.state.schema.nodes[node];
		if (type == null) {
			return;
		}
		const tr = view.state.tr.replaceWith(query.from, query.to, type.create({ value }));
		view.dispatch(tr.insertText(' '));
		view.focus();
		this.$query.set(null);
	}

	close(): void {
		this.$query.set(null);
	}

	plugin() {
		return $prose(
			() =>
				new Plugin({
					key: new PluginKey('kioku-link-search'),
					view: (view) => {
						this.view = view;
						return {
							update: (next) => this.$query.set(findQuery(next.state, next)),
							// An editor created twice, as React's strict mode does, may be destroyed after the next one
							destroy: () => {
								if (this.view === view) {
									this.view = null;
									this.$query.set(null);
								}
							}
						};
					},
					props: {
						// A DOM handler runs before every plugin's keymap, so Enter picks a page instead of splitting
						handleDOMEvents: {
							keydown: (_view, event) => {
								if (this.$query.get() == null || this.onKey == null) {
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
				})
		);
	}
}

const OPEN_LINK = /\[\[([^[\]\n]*)$/;
// An `@` starting a word, so an email doesn't open the menu, then up to 40 characters not starting with a space
const OPEN_MENTION = /(?:^|[\s([{"'“‘])@((?:[^\s@][^@\n]{0,39})?)$/;

function findQuery(state: EditorState, view: EditorView): TLinkQuery | null {
	const { selection } = state;
	if (!selection.empty || !selection.$from.parent.isTextblock) {
		return null;
	}
	const { $from } = selection;
	if ($from.parent.type.spec.code === true) {
		return null;
	}
	const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '￼');
	const link = OPEN_LINK.exec(before);
	const mention = link == null ? OPEN_MENTION.exec(before) : null;
	const match = link ?? mention;
	if (match == null) {
		return null;
	}
	// A mention's match starts with the character before the `@`
	const from = $from.pos - (match[0].length - (mention != null ? match[0].indexOf('@') : 0));
	const coords = view.coordsAtPos(from);
	return {
		trigger: link != null ? '[[' : '@',
		query: match[1] ?? '',
		from,
		to: $from.pos,
		left: coords.left,
		top: coords.top,
		bottom: coords.bottom,
		bounds: contentBounds(view.dom)
	};
}
