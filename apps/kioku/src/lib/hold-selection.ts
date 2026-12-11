/**
 * Keeps a press that may become a drag, such as a sidebar row's or a board card's, from selecting text until it is
 * let go: from the press, by blocking `selectstart`, and once the press turns into a drag (`carry`), by clearing a
 * selection it made and setting `user-select: none` on the body, which WebKit honours only in part, as a press on a
 * row that can't be selected still selects a label the pointer moves over. The body's style waits for the drag since
 * it changes an inherited property of every element: WebKit styles the whole window again for it, tens of
 * milliseconds on a big page, which a click shouldn't wait for.
 */
export function holdSelection(): TSelectionHold {
	const prevent = (event: Event): void => event.preventDefault();
	document.addEventListener('selectstart', prevent);
	let isCarried = false;
	return {
		carry: () => {
			if (isCarried) {
				return;
			}
			isCarried = true;
			clearSelection();
			document.body.style.setProperty('-webkit-user-select', 'none');
			document.body.style.setProperty('user-select', 'none');
		},
		release: () => {
			document.removeEventListener('selectstart', prevent);
			if (isCarried) {
				document.body.style.removeProperty('-webkit-user-select');
				document.body.style.removeProperty('user-select');
			}
		}
	};
}

export interface TSelectionHold {
	/** The press became a drag: no text selection until it is let go */
	carry: () => void;
	/** The press was let go */
	release: () => void;
}

/** Clears the window's text selection, such as one a press made before a drag started */
function clearSelection(): void {
	const selection = window.getSelection();
	if (selection != null && !selection.isCollapsed) {
		selection.removeAllRanges();
	}
}
