import { createState } from 'feature-state';
import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { linkAround } from '../ops/links';
import { contentBounds, type TBox } from './placement';
import type { SelectionToolbarCx } from './SelectionToolbarCx';

/**
 * Notion's card under a web link in text while the pointer rests on it: the address, which opens it, Copy, and Edit,
 * which selects the link's text and opens the toolbar's link field, where Remove link is. The card stays while the
 * pointer moves from the link onto it.
 */
export class LinkCardCx {
	readonly $card = createState<TLinkCard | null>(null);
	private editor: EditorView | null = null;
	private timer = 0;

	constructor(private readonly toolbar: SelectionToolbarCx) {}

	/** Keeps the card while the pointer is on it */
	hold(): void {
		window.clearTimeout(this.timer);
	}

	/** Hides the card a moment after the pointer left it or its link */
	release(): void {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => this.$card.set(null), HIDE_DELAY_MS);
	}

	edit(): void {
		const card = this.$card.get();
		this.$card.set(null);
		if (card != null) {
			this.toolbar.editLink(card.from, card.to);
		}
	}

	plugin(): Plugin {
		return new Plugin({
			key: new PluginKey('kioku-link-card'),
			view: (view) => {
				this.editor = view;
				return {
					update: (next, before) => {
						if (next.state.doc !== before.doc) {
							this.$card.set(null);
						}
					},
					destroy: () => {
						window.clearTimeout(this.timer);
						if (this.editor === view) {
							this.editor = null;
							this.$card.set(null);
						}
					}
				};
			},
			props: {
				handleDOMEvents: {
					mouseover: (view, event) => {
						const link = webLink(event.target);
						if (link == null) {
							return false;
						}
						window.clearTimeout(this.timer);
						this.timer = window.setTimeout(() => this.show(view, link), SHOW_DELAY_MS);
						return false;
					},
					mouseout: (_view, event) => {
						if (webLink(event.target) != null && webLink(event.relatedTarget) == null) {
							this.release();
						}
						return false;
					},
					mousedown: () => {
						window.clearTimeout(this.timer);
						this.$card.set(null);
						return false;
					}
				}
			}
		});
	}

	private show(view: EditorView, link: HTMLElement): void {
		if (!link.isConnected || this.editor !== view) {
			return;
		}
		const found = linkAround(view.state.doc, view.posAtDOM(link, 0));
		if (found == null) {
			return;
		}
		const rect = link.getBoundingClientRect();
		this.$card.set({
			url: String(found.mark.attrs['url']),
			from: found.from,
			to: found.to,
			line: { left: rect.left, top: rect.top, bottom: rect.bottom },
			bounds: contentBounds(view.dom),
			isEditable: view.editable
		});
	}
}

export interface TLinkCard {
	url: string;
	/** The link's text in the editor */
	from: number;
	to: number;
	/** The link's box, in viewport coordinates */
	line: { left: number; top: number; bottom: number };
	bounds: TBox;
	/** Whether Edit is offered: not on a read-only page */
	isEditable: boolean;
}

function webLink(target: EventTarget | null): HTMLElement | null {
	return target instanceof Element ? target.closest<HTMLElement>('a.kk-link') : null;
}

// As Notion's card: shown once the pointer rests on the link, and kept for the move onto it
const SHOW_DELAY_MS = 300;
const HIDE_DELAY_MS = 200;
