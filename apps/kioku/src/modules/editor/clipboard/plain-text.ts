/*
 * Plain text as other apps write lists, read as Markdown. Markdown knows `-` and `1.` lines as list items, but not
 * the bullets that Mail, Pages, a PDF or a chat writes, `• Milk`.
 */

/** Whether `line` starts with a bullet as another app writes it, "• Milk" */
export function isBullet(line: string): boolean {
	return BULLET.test(line);
}

/**
 * `text` with its bullets as Markdown's list items, nested by their indent, and the line after a list that isn't
 * indented under it as its own paragraph. A text without bullets stays as it is.
 */
export function bulletsAsMarkdown(text: string): string {
	const lines = text.split(/\r?\n/);
	if (!lines.some(isBullet)) {
		return text;
	}
	// The items a line may go under, the innermost last: where each was in the text, where it goes and where what is
	// in it goes
	const items: { from: number; to: number; inside: number }[] = [];
	const out: string[] = [];
	for (const line of lines) {
		const [, space = '', marker, rest = ''] = ITEM.exec(line) ?? [];
		const from = width(space);
		if (marker == null) {
			const [, lineSpace = '', words = ''] = /^([ \t]*)(.*)$/.exec(line) ?? [];
			const item = items.at(-1);
			if (words === '') {
				out.push('');
			} else if (item != null && width(lineSpace) > item.from) {
				out.push(' '.repeat(item.inside) + words);
			} else {
				if (item != null && out.at(-1) !== '') {
					out.push('');
				}
				items.length = 0;
				out.push(line);
			}
			continue;
		}
		while ((items.at(-1)?.from ?? -1) > from) {
			items.pop();
		}
		let item = items.at(-1);
		if (item == null || item.from < from) {
			const to = item?.inside ?? 0;
			item = { from, to, inside: to };
			items.push(item);
		}
		const mark = /^[-*+\d]/.test(marker) ? marker : '-';
		item.inside = item.to + mark.length + 1;
		out.push(`${' '.repeat(item.to)}${mark} ${rest}`);
	}
	return out.join('\n');
}

function width(space: string): number {
	return space.replace(/\t/g, '    ').length;
}

const BULLET = /^[ \t]*[•◦▪▫‣⁃●○■][ \t]/;
// A list item's line: its indent, its marker and its words
const ITEM = /^([ \t]*)([•◦▪▫‣⁃●○■*+-]|\d{1,9}[.)])[ \t]+(.*)$/;
