/**
 * Text boxes hold a small subset of HTML in their label, kept safe with an allow-list
 * so a pasted diagram can't smuggle anything in. Plain labels pass through as plain text.
 */

export type TextAlign = 'left' | 'center' | 'right';

const ALLOWED_TAGS = new Set(['b', 'i', 'u', 'br', 'span', 'strong', 'em']);
const LINE_BREAK = /<\/(?:div|p)>|<br\s*\/?>/gi;
const STYLE_MARKUP = /font-weight:\s*(bold|[6-9]00)|font-style:\s*italic|text-decoration[^;]*underline/gi;

export const hasMarkup = (text: string): boolean => /<[a-z][^>]*>/i.test(text);

const escapeHtml = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function decodeEntities(text: string): string {
	return text.replaceAll('&nbsp;', ' ').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
}

/** Keeps allowed tags with no attributes, except spans' bold, italic and underline styles. */
export function sanitizeRichText(html: string): string {
	return html
		.replace(/<\/?(?:div|p)[^>]*>/gi, (tag) => (tag.startsWith('</') ? '<br>' : ''))
		.replace(/<(\/?)([a-z0-9]+)([^>]*)>/gi, (_match, slash: string, rawName: string, rest: string) => {
			const name = rawName.toLowerCase();
			if (!ALLOWED_TAGS.has(name)) return '';
			if (slash) return `</${name}>`;
			if (name !== 'span') return `<${name}>`;
			const styles = (rest.match(STYLE_MARKUP) ?? []).join(';');
			return styles ? `<span style="${styles}">` : '<span>';
		})
		.replace(/(<br>)+$/, '');
}

/** What goes into the editor: markup as it is, plain text escaped. */
export const richTextToHtml = (label: string): string => (hasMarkup(label) ? sanitizeRichText(label) : escapeHtml(label).replaceAll('\n', '<br>'));

/** What an on-canvas editor's contents save as. A zone's name is one plain line. */
export function labelFromEditor(html: string, isZone: boolean): string {
	const clean = sanitizeRichText(html.replaceAll('&nbsp;', ' '));
	if (!isZone) return clean;
	return decodeEntities(clean.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export interface TextRun {
	text: string;
	bold: boolean;
	italic: boolean;
	underline: boolean;
}

/** The label as lines of styled runs, which is what exports need to draw it. */
export function richTextLines(label: string): TextRun[][] {
	if (!hasMarkup(label)) return label.split('\n').map((line) => [{ text: line, bold: false, italic: false, underline: false }]);
	const clean = sanitizeRichText(label);
	const lines: TextRun[][] = [];
	for (const part of clean.split(LINE_BREAK)) {
		const runs: TextRun[] = [];
		const stack: { bold: boolean; italic: boolean; underline: boolean }[] = [{ bold: false, italic: false, underline: false }];
		for (const piece of part.split(/(<[^>]+>)/)) {
			if (!piece) continue;
			const tag = /^<(\/?)([a-z]+)([^>]*)>$/i.exec(piece);
			const top = stack[stack.length - 1] as { bold: boolean; italic: boolean; underline: boolean };
			if (tag) {
				if (tag[1]) {
					if (stack.length > 1) stack.pop();
					continue;
				}
				const name = (tag[2] as string).toLowerCase();
				const styles = tag[3] ?? '';
				stack.push({
					bold: top.bold || name === 'b' || name === 'strong' || /font-weight/i.test(styles),
					italic: top.italic || name === 'i' || name === 'em' || /italic/i.test(styles),
					underline: top.underline || name === 'u' || /underline/i.test(styles)
				});
				continue;
			}
			runs.push({ text: decodeEntities(piece), ...top });
		}
		lines.push(runs.length > 0 ? runs : [{ text: '', bold: false, italic: false, underline: false }]);
	}
	return lines;
}

export const plainText = (label: string): string => richTextLines(label).map((line) => line.map((run) => run.text).join('')).join('\n');
