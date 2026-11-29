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

/**
 * Where Markdown mode puts the caret in a page's file, `text`, for the caret the page's editor had: at the same place
 * in the line that holds its block's text, else after the text before the caret, else at the start of the body,
 * after the frontmatter. A block's text with marks, such as bold, isn't in the file as it reads, so the text before
 * the caret finds its line.
 */
export function markdownCaret(text: string, caret: TEditorCaret | null): number {
	const body = bodyStart(text);
	if (caret == null || typeof caret === 'string') {
		return body;
	}
	const whole = caret.text.trim() === '' ? -1 : text.indexOf(caret.text, body);
	if (whole >= 0) {
		return whole + caret.offset;
	}
	const before = caret.text.slice(0, caret.offset);
	const start = before.trim() === '' ? -1 : text.indexOf(before, body);
	return start >= 0 ? start + before.length : body;
}

/** The caret the page's editor reports, see `TKernelEditorHandle.caret` */
export type TEditorCaret = 'start' | { text: string; offset: number };

/** The first line after the frontmatter that holds text, or the file's start without frontmatter */
function bodyStart(text: string): number {
	const frontmatter = /^---\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/.exec(text);
	let at = frontmatter?.[0].length ?? 0;
	while (text[at] === '\n' || text[at] === '\r') {
		at += 1;
	}
	return Math.min(at, text.length);
}
