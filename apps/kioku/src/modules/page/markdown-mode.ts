import { createState } from 'feature-state';

/*
 * Whether a page tab shows its page or its file as Markdown text belongs to the page shown there, as VS Code's preview
 * belongs to its editor: another page opens as its page, and going back to a page in the same tab shows it as it was
 * left. ⇧⌘\ and the page's menu flip it for the page in front. It is the window's state, kept while the window is
 * open, as how far each page was scrolled is, and never written to a file.
 */

/** The pages shown as Markdown, each by its place, see `markdownPlace` */
export const $markdownPlaces = createState<ReadonlySet<string>>(new Set());

/** Where a page shows for its Markdown mode: the tab `tab` and the page by its key, which its renames keep */
export function markdownPlace(tab: string, pageKey: string): string {
	return `${tab}\n${pageKey}`;
}

export function toggleMarkdownMode(place: string): void {
	setMarkdownMode(place, !$markdownPlaces.get().has(place));
}

export function setMarkdownMode(place: string, isMarkdown: boolean): void {
	const places = $markdownPlaces.get();
	if (places.has(place) === isMarkdown) {
		return;
	}
	const next = new Set(places);
	if (isMarkdown) {
		next.add(place);
	} else {
		next.delete(place);
	}
	$markdownPlaces.set(next);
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
