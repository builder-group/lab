import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, type EditorState } from '@milkdown/kit/prose/state';
import type { EditorView } from '@milkdown/kit/prose/view';
import { $inputRule, $nodeSchema, $prose } from '@milkdown/kit/utils';
import { createState } from 'feature-state';
import type { TWikiLinkNode } from '../markdown/remark-kioku';

/*
 * `[[Page]]` links in text: an inline node that keeps the link as written, so `[[Page#Heading|label]]` survives
 * editing. Clicking one opens the page, and typing `[[` opens a page search.
 */

export const wikiLinkSchema = $nodeSchema('wiki_link', () => ({
	group: 'inline',
	inline: true,
	atom: true,
	selectable: true,
	attrs: { value: { default: '', validate: 'string' } },
	parseDOM: [
		{
			tag: 'a[data-type="wikilink"]',
			getAttrs: (dom: HTMLElement) => ({ value: dom.dataset['value'] ?? '' })
		}
	],
	toDOM: (node: ProseNode) => {
		const value = String(node.attrs['value']);
		return [
			'a',
			{ 'data-type': 'wikilink', 'data-value': value, 'href': '#', 'class': 'kioku-wikilink' },
			wikiLinkLabel(value)
		];
	},
	parseMarkdown: {
		match: ({ type }) => type === 'wikiLink',
		runner: (state, node, type) => {
			state.addNode(type, { value: (node as unknown as TWikiLinkNode).value });
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'wiki_link',
		runner: (state, node) => {
			// Raw, so the brackets aren't escaped
			state.addNode('html', undefined, `[[${String(node.attrs['value'])}]]`);
		}
	}
}));

/** The text a link shows: its label, otherwise the page name without folder or heading */
export function wikiLinkLabel(value: string): string {
	const [target = '', label] = value.split('|');
	if (label != null && label.trim() !== '') {
		return label.trim();
	}
	return (target.split('#')[0] ?? '').split('/').pop()?.trim() ?? target;
}

/** The page a link points at, without heading and label */
export function wikiLinkTarget(value: string): string {
	return (value.split('|')[0] ?? '').split('#')[0]?.trim() ?? '';
}

/** Typing `[[Page]]` by hand makes it a link */
export const wikiLinkInputRule = $inputRule(
	(ctx) =>
		new InputRule(/\[\[([^[\]\n]+)\]\]$/, (state, match, start, end) => {
			const value = match[1] ?? '';
			return state.tr.replaceWith(start, end, wikiLinkSchema.type(ctx).create({ value }));
		})
);

export interface TLinkQuery {
	/** Text typed after `[[` */
	query: string;
	from: number;
	to: number;
	/** Where the popup goes, in viewport coordinates */
	left: number;
	top: number;
}

/**
 * The `[[` page search: the editor reports what is typed, the React popup lists pages, and arrow keys and Enter
 * reach the popup through `onKey` while it shows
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

	pick(value: string): void {
		const view = this.view;
		const query = this.$query.get();
		if (view == null || query == null) {
			return;
		}
		const type = view.state.schema.nodes['wiki_link'];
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
								const isHandled = event.key === 'Escape' || this.onKey(event.key);
								if (event.key === 'Escape') {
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
	const match = OPEN_LINK.exec(before);
	if (match == null) {
		return null;
	}
	const from = $from.pos - match[0].length;
	const coords = view.coordsAtPos(from);
	return { query: match[1] ?? '', from, to: $from.pos, left: coords.left, top: coords.bottom };
}

/** Opens the page a clicked link points at */
export function wikiLinkClick(onOpen: (value: string) => void) {
	return $prose(
		() =>
			new Plugin({
				key: new PluginKey('kioku-wikilink-click'),
				props: {
					handleDOMEvents: {
						click: (_view, event) => {
							const link = (event.target as HTMLElement | null)?.closest<HTMLElement>(
								'a[data-type="wikilink"]'
							);
							if (link == null) {
								return false;
							}
							event.preventDefault();
							onOpen(link.dataset['value'] ?? '');
							return true;
						}
					}
				}
			})
	);
}
