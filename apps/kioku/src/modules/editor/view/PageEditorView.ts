import type { EditorState } from 'prosemirror-state';
import { EditorView, type DirectEditorProps } from 'prosemirror-view';
import { keepScroll } from '@/lib';

/**
 * The editor's view, of a page's text and its title, which scrolls to its caret only as a change of its state asks,
 * never because it takes focus: focus comes back to it as a popup over the page closes, a menu or a panel, while the
 * caret may be far from what shows.
 *
 * - WebKit scrolls an editable element's selection into view on `focus`, see `keepScroll`.
 * - Where focus was in a field meanwhile, WebKit puts the caret at the text's start; ProseMirror puts it back and
 *   scrolls to it, which it does nowhere else outside a state change.
 */
export class PageEditorView extends EditorView {
	private readonly stateUpdate: { isRunning: boolean };

	constructor(place: HTMLElement | { mount: HTMLElement }, props: DirectEditorProps) {
		const stateUpdate = { isRunning: false };
		super(place, { ...props, handleScrollToSelection: () => !stateUpdate.isRunning });
		this.stateUpdate = stateUpdate;
	}

	override updateState(state: EditorState): void {
		const wasRunning = this.stateUpdate.isRunning;
		this.stateUpdate.isRunning = true;
		try {
			super.updateState(state);
		} finally {
			this.stateUpdate.isRunning = wasRunning;
		}
	}

	override focus(): void {
		keepScroll(this.dom, () => super.focus());
	}
}
