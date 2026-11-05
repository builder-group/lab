/** The Markdown a Guide article uses. Small on purpose: an article has no raw HTML, and every link is checked. */

export type TInline = { type: 'text'; text: string } | { type: 'code'; text: string } | { type: 'strong'; children: TInline[] } | { type: 'em'; children: TInline[] } | { type: 'link'; href: string; children: TInline[] };

export type TBlock =
	| { type: 'heading'; level: 1 | 2 | 3; children: TInline[] }
	| { type: 'paragraph'; children: TInline[] }
	| { type: 'list'; isOrdered: boolean; items: TInline[][] }
	| { type: 'code'; language: string; text: string }
	| { type: 'quote'; children: TInline[] }
	| { type: 'table'; head: TInline[][]; rows: TInline[][][] }
	| { type: 'rule' };

export interface TFrontMatter {
	[key: string]: string;
}

/** Splits `---` front matter from the body. An article can say its `group`; everything else is the Markdown. */
export function splitFrontMatter(text: string): { meta: TFrontMatter; body: string } {
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
	if (match == null) {
		return { meta: {}, body: text };
	}
	const meta: TFrontMatter = {};
	for (const line of (match[1] ?? '').split(/\r?\n/)) {
		const separator = line.indexOf(':');
		if (separator > 0) {
			meta[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
		}
	}
	return { meta, body: text.slice(match[0].length) };
}

export function parseMarkdown(text: string): TBlock[] {
	const lines = text.replace(/\r\n/g, '\n').split('\n');
	const blocks: TBlock[] = [];
	let index = 0;

	while (index < lines.length) {
		const line = lines[index] ?? '';
		if (line.trim() === '') {
			index += 1;
			continue;
		}

		const fence = /^```(\S*)\s*$/.exec(line);
		if (fence != null) {
			const body: string[] = [];
			index += 1;
			while (index < lines.length && !/^```\s*$/.test(lines[index] ?? '')) {
				body.push(lines[index] ?? '');
				index += 1;
			}
			index += 1;
			blocks.push({ type: 'code', language: fence[1] ?? '', text: body.join('\n') });
			continue;
		}

		const heading = /^(#{1,3})\s+(.*)$/.exec(line);
		if (heading != null) {
			blocks.push({ type: 'heading', level: (heading[1] ?? '#').length as 1 | 2 | 3, children: parseInline(heading[2] ?? '') });
			index += 1;
			continue;
		}

		if (/^(---|\*\*\*)\s*$/.test(line)) {
			blocks.push({ type: 'rule' });
			index += 1;
			continue;
		}

		if (line.startsWith('>')) {
			const quote: string[] = [];
			while (index < lines.length && (lines[index] ?? '').startsWith('>')) {
				quote.push((lines[index] ?? '').replace(/^>\s?/, ''));
				index += 1;
			}
			blocks.push({ type: 'quote', children: parseInline(quote.join(' ')) });
			continue;
		}

		if (/^\|.*\|\s*$/.test(line) && /^\|[\s:|-]+\|\s*$/.test(lines[index + 1] ?? '')) {
			const head = splitRow(line);
			index += 2;
			const rows: TInline[][][] = [];
			while (index < lines.length && /^\|.*\|\s*$/.test(lines[index] ?? '')) {
				rows.push(splitRow(lines[index] ?? ''));
				index += 1;
			}
			blocks.push({ type: 'table', head, rows });
			continue;
		}

		const listMatch = /^(\s*)([-*]|\d+\.)\s+/.exec(line);
		if (listMatch != null) {
			const isOrdered = /\d/.test(listMatch[2] ?? '');
			const items: TInline[][] = [];
			while (index < lines.length) {
				const item = /^\s*(?:[-*]|\d+\.)\s+(.*)$/.exec(lines[index] ?? '');
				if (item == null) {
					break;
				}
				items.push(parseInline(item[1] ?? ''));
				index += 1;
			}
			blocks.push({ type: 'list', isOrdered, items });
			continue;
		}

		const paragraph: string[] = [];
		while (index < lines.length) {
			const next = lines[index] ?? '';
			if (next.trim() === '' || /^(```|#{1,3}\s|>|\|.*\|\s*$|\s*(?:[-*]|\d+\.)\s)/.test(next)) {
				break;
			}
			paragraph.push(next.trim());
			index += 1;
		}
		blocks.push({ type: 'paragraph', children: parseInline(paragraph.join(' ')) });
	}
	return blocks;
}

function splitRow(line: string): TInline[][] {
	return line
		.trim()
		.replace(/^\||\|$/g, '')
		.split('|')
		.map((cell) => parseInline(cell.trim()));
}

const INLINE = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|\[([^\]]+)\]\(([^)\s]+)\)/;

export function parseInline(text: string): TInline[] {
	const inlines: TInline[] = [];
	let rest = text;
	while (rest !== '') {
		const match = INLINE.exec(rest);
		if (match == null) {
			inlines.push({ type: 'text', text: rest });
			break;
		}
		if (match.index > 0) {
			inlines.push({ type: 'text', text: rest.slice(0, match.index) });
		}
		if (match[1] != null) {
			inlines.push({ type: 'code', text: match[1] });
		} else if (match[2] != null) {
			inlines.push({ type: 'strong', children: parseInline(match[2]) });
		} else if (match[3] != null) {
			inlines.push({ type: 'em', children: parseInline(match[3]) });
		} else if (match[4] != null && match[5] != null) {
			inlines.push(isSafeLink(match[5]) ? { type: 'link', href: match[5], children: parseInline(match[4]) } : { type: 'text', text: match[4] });
		}
		rest = rest.slice(match.index + match[0].length);
	}
	return inlines;
}

/** Web links, and `guide:` links to another article. Nothing else leaves an article. */
function isSafeLink(href: string): boolean {
	return /^https?:\/\//.test(href) || href.startsWith('guide:');
}

export function inlineText(inlines: TInline[]): string {
	return inlines
		.map((inline) => {
			switch (inline.type) {
				case 'text':
				case 'code':
					return inline.text;
				case 'strong':
				case 'em':
				case 'link':
					return inlineText(inline.children);
			}
		})
		.join('');
}
