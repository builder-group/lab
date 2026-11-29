import { createState } from 'feature-state';

/*
 * Whether a page tab shows its page or its file as Markdown text, one setting for every page tab on this device, like
 * the review's Page or Markdown. ⇧⌘\ and the page's menu flip it. It is device state, never written to a file.
 */

// Declared before the state, which reads it as the module loads
const MARKDOWN_MODE_KEY = 'kioku:page-mode';

/** Whether page tabs show their file as Markdown text */
export const $isMarkdownMode = createState(readMarkdownMode());

export function toggleMarkdownMode(): void {
	setMarkdownMode(!$isMarkdownMode.get());
}

export function setMarkdownMode(isMarkdown: boolean): void {
	$isMarkdownMode.set(isMarkdown);
	try {
		localStorage.setItem(MARKDOWN_MODE_KEY, isMarkdown ? 'markdown' : 'page');
	} catch {
		// Storage can be full or blocked; the mode then lasts until the window closes
	}
}

function readMarkdownMode(): boolean {
	try {
		return localStorage.getItem(MARKDOWN_MODE_KEY) === 'markdown';
	} catch {
		return false;
	}
}
