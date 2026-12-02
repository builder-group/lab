/**
 * Keeps a press that may become a drag, such as a sidebar row's or a board card's, from selecting text until it is
 * let go. Setting `user-select: none` on the body isn't enough in WebKit, where a press on a row that can't be
 * selected still selects a label the pointer moves over. Answers the release.
 */
export function holdSelection(): () => void {
	const prevent = (event: Event): void => event.preventDefault();
	document.addEventListener('selectstart', prevent);
	document.body.style.setProperty('-webkit-user-select', 'none');
	document.body.style.setProperty('user-select', 'none');
	return () => {
		document.removeEventListener('selectstart', prevent);
		document.body.style.removeProperty('-webkit-user-select');
		document.body.style.removeProperty('user-select');
	};
}

/** Clears the window's text selection, such as one a press made before a drag started */
export function clearSelection(): void {
	const selection = window.getSelection();
	if (selection != null && !selection.isCollapsed) {
		selection.removeAllRanges();
	}
}
