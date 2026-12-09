import { createState } from 'feature-state';
import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { linkValue } from '../view/inline-views';
import { contentBounds, type TBox } from './placement';

/**
 * Notion's preview of a page while the pointer rests on a link to it: a page link in text, a mention, a link row or a
 * link to a block. This says which link and where it is; the page module's card, `TPagePreviewProps`, shows the page.
 * The card stays while the pointer moves from the link onto it, and a click, a key, a drag, the pointer off both or
 * the window turning inactive hides it. An inactive window shows none, and none shows while a button is held, as
 * during any drag: a block's, a row's or a selection's, which pass over links on their way.
 */
export class PagePreviewCx {
	readonly $shown = createState<TPagePreviewAt | null>(null);
	private editor: EditorView | null = null;
	private timer = 0;
	private isDragging = false;
	// An inactive window shows no card, as macOS shows no hover help there: after a drop from Finder the window
	// hears a pointer over whatever link moved under the drag's last place, while the person is still in Finder
	private isWindowActive = true;
	private readonly onWindowBlur = (): void => {
		this.isWindowActive = false;
		this.hide();
	};
	private readonly onWindowFocus = (): void => {
		this.isWindowActive = true;
	};
	// While a card shows: a pointer off its link and off the card hides it, also when no mouseout came, such as after
	// a drag from another app or when the link moved away under a still pointer
	private readonly onPointerMove = (event: PointerEvent): void => {
		const shown = this.$shown.get();
		const target = event.target instanceof Element ? event.target : null;
		if (shown != null && !shown.element.contains(target) && target?.closest(CARD) == null) {
			this.release();
		}
	};
	private readonly onDragStart = (): void => {
		this.isDragging = true;
		this.hide();
	};
	private readonly onDragEnd = (event: DragEvent): void => {
		// A drag leaving the window ends its part here; one moving between elements inside goes on
		if (event.type !== 'dragleave' || event.relatedTarget == null) {
			this.isDragging = false;
		}
	};

	constructor(private readonly openPage: (link: string) => void) {}

	/** Keeps the card while the pointer is on it */
	hold(): void {
		window.clearTimeout(this.timer);
	}

	/** Hides the card a moment after the pointer left it or its link */
	release(): void {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => this.hide(), HIDE_DELAY_MS);
	}

	/** Opens the page the card shows, as a click on its link does */
	open(): void {
		const shown = this.$shown.get();
		this.hide();
		if (shown != null) {
			this.openPage(shown.link);
		}
	}

	hide(): void {
		window.clearTimeout(this.timer);
		window.removeEventListener('pointermove', this.onPointerMove, true);
		this.$shown.set(null);
	}

	plugin(): Plugin {
		return new Plugin({
			key: new PluginKey('kioku-page-preview'),
			view: (view) => {
				this.editor = view;
				window.addEventListener('dragenter', this.onDragStart, true);
				window.addEventListener('blur', this.onWindowBlur);
				window.addEventListener('focus', this.onWindowFocus);
				window.addEventListener('drop', this.onDragEnd, true);
				window.addEventListener('dragend', this.onDragEnd, true);
				window.addEventListener('dragleave', this.onDragEnd, true);
				return {
					destroy: () => {
						window.removeEventListener('dragenter', this.onDragStart, true);
						window.removeEventListener('drop', this.onDragEnd, true);
						window.removeEventListener('dragend', this.onDragEnd, true);
						window.removeEventListener('dragleave', this.onDragEnd, true);
						window.removeEventListener('blur', this.onWindowBlur);
						window.removeEventListener('focus', this.onWindowFocus);
						if (this.editor === view) {
							this.editor = null;
							this.hide();
						}
					}
				};
			},
			props: {
				handleDOMEvents: {
					mouseover: (view, event) => {
						const link = pageLink(event.target);
						if (link == null) {
							return false;
						}
						window.clearTimeout(this.timer);
						if (event.buttons !== 0) {
							this.hide();
							return false;
						}
						if (this.$shown.get()?.element !== link) {
							this.timer = window.setTimeout(() => this.show(view, link), SHOW_DELAY_MS);
						}
						return false;
					},
					mouseout: (_view, event) => {
						const from = pageLink(event.target);
						if (from != null && pageLink(event.relatedTarget) !== from) {
							this.release();
						}
						return false;
					},
					mousedown: () => {
						this.hide();
						return false;
					},
					keydown: () => {
						this.hide();
						return false;
					},
					// A drag passes over links without a mouseout: no card while it moves, none after its drop
					dragover: () => {
						this.hide();
						return false;
					}
				}
			}
		});
	}

	private show(view: EditorView, element: HTMLElement): void {
		if (!element.isConnected || this.editor !== view || this.isDragging || !this.isWindowActive) {
			return;
		}
		window.addEventListener('pointermove', this.onPointerMove, true);
		// Notion's card hangs under the link's text, also on a link row
		const label = element.querySelector('.kioku-wikilink-label') ?? element;
		const rect = label.getBoundingClientRect();
		this.$shown.set({
			link: linkValue(element),
			element,
			line: { left: rect.left, top: rect.top, bottom: rect.bottom },
			bounds: contentBounds(view.dom)
		});
	}
}

/** The link a card previews */
export interface TPagePreviewAt {
	/** The link as `TLinksCapability.openPage` takes it, `page#^id` for a link to a block */
	link: string;
	element: HTMLElement;
	/** The link's text box, in viewport coordinates */
	line: { left: number; top: number; bottom: number };
	bounds: TBox;
}

/** What the page module's card gets: the preview to show and hold, and the page it is shown from */
export interface TPagePreviewProps {
	preview: PagePreviewCx;
	pagePath: string;
}

// A page link, also when the pointer is anywhere on a link row, as the row opens its page
function pageLink(target: EventTarget | null): HTMLElement | null {
	if (!(target instanceof Element)) {
		return null;
	}
	return (
		target.closest<HTMLElement>('a[data-type="wikilink"]') ??
		target.closest('.kioku-link-row')?.querySelector<HTMLElement>('a[data-type="wikilink"]') ??
		null
	);
}

// As Notion's preview: shown once the pointer rests on the link, and kept for the move onto it
/** The card, which `TPagePreviewProps`' component marks so a pointer on it keeps it */
export const PAGE_PREVIEW_CARD = 'data-page-preview';
const CARD = `[${PAGE_PREVIEW_CARD}]`;
const SHOW_DELAY_MS = 500;
const HIDE_DELAY_MS = 200;
