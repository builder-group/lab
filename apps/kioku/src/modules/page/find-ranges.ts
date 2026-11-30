/**
 * The matches of `query` in the text shown under `root`, in page order, as ranges, ignoring case. A match may run
 * over formatting, such as a bold word inside it, but never from one line or cell into the next. Text that doesn't
 * show, such as in a closed toggle, and text in the editor's own chrome, such as menus and buttons, isn't searched.
 */
export function findRanges(root: HTMLElement, query: string): Range[] {
	const needle = query.trim().toLocaleLowerCase();
	if (needle === '') {
		return [];
	}
	const ranges: Range[] = [];
	let run: { node: Text; start: number }[] = [];
	let text = '';
	let runOwner: Element | null = null;
	const flush = (): void => {
		const haystack = text.toLocaleLowerCase();
		for (
			let at = haystack.indexOf(needle);
			at >= 0;
			at = haystack.indexOf(needle, at + needle.length)
		) {
			const start = locate(run, at);
			const end = locate(run, at + needle.length);
			if (start != null && end != null) {
				const range = document.createRange();
				range.setStart(start.node, start.offset);
				range.setEnd(end.node, end.offset);
				ranges.push(range);
			}
		}
		run = [];
		text = '';
	};
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
		acceptNode: (node) => {
			const parent = node.parentElement;
			if (parent == null || node.nodeValue === '' || parent.closest(SKIPPED) != null) {
				return NodeFilter.FILTER_REJECT;
			}
			return parent.checkVisibility() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
		}
	});
	for (let node = walker.nextNode(); node != null; node = walker.nextNode()) {
		const owner = node.parentElement?.closest(LINE) ?? node.parentElement;
		if (owner !== runOwner) {
			flush();
			runOwner = owner;
		}
		run.push({ node: node as Text, start: text.length });
		text += node.nodeValue ?? '';
	}
	flush();
	return ranges;
}

// What one stretch of text is: a line of a block, a cell, or a row's or a card's part
const LINE = '.kk-line, td, th, p, li, h1, h2, h3';

// Chrome inside the page that isn't its text
const SKIPPED = '[aria-hidden="true"], button, .kk-lead, svg, style, script';

function locate(
	run: { node: Text; start: number }[],
	at: number
): { node: Text; offset: number } | null {
	for (let i = run.length - 1; i >= 0; i--) {
		const piece = run[i];
		if (piece != null && piece.start <= at) {
			return { node: piece.node, offset: at - piece.start };
		}
	}
	return null;
}
