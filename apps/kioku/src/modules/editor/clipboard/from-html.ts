/**
 * A web page's copied HTML as Markdown in Kioku's grammar, so a paste keeps its structure as Notion's does:
 * headings, lists with their nesting and to-dos, quotes, code with its language, simple tables, rules, web images,
 * and bold, italic, strikethrough, underline, code, highlights and web links in text. Everything else is read as its text:
 * styles, classes, scripts, forms and embeds are never carried over, and only `http`, `https` and `mailto` links
 * are kept. The Markdown engine then reads the result as it reads any file, so a paste can't hold what a page can't.
 */
export function htmlToMarkdown(html: string): string {
	const document = new DOMParser().parseFromString(html, 'text/html');
	return blocksOf(document.body).join('\n\n').trim();
}

// The blocks of an element's children, each as its Markdown
function blocksOf(parent: Element): string[] {
	const blocks: string[] = [];
	let inline: ChildNode[] = [];
	const flush = (): void => {
		const text = inlineOf(inline).trim();
		if (text !== '') {
			blocks.push(text.split('\n').map(escapeLineStart).join('\n'));
		}
		inline = [];
	};
	for (const child of Array.from(parent.childNodes)) {
		if (child instanceof Element && isDropped(child)) {
			continue;
		}
		if (!(child instanceof Element) || !isBlock(child)) {
			inline.push(child);
			continue;
		}
		flush();
		blocks.push(...blockOf(child));
	}
	flush();
	return blocks;
}

function blockOf(element: Element): string[] {
	const tag = element.tagName.toLowerCase();
	switch (tag) {
		case 'h1':
		case 'h2':
		case 'h3':
		case 'h4':
		case 'h5':
		case 'h6': {
			// A heading's weight copied as a style, as Chrome copies it, isn't bold text in it
			const text = oneLine(inlineOf(Array.from(element.childNodes))).replace(
				/^\*\*([^*]+)\*\*$/,
				'$1'
			);
			// Kioku's headings go to level 3, as Notion's do
			return text !== '' ? [`${'#'.repeat(Math.min(3, Number(tag[1])))} ${text}`] : [];
		}
		case 'ul':
		case 'ol':
			return [listOf(element)].filter((list) => list !== '');
		case 'blockquote': {
			const inner = blocksOf(element).join('\n\n');
			return inner !== '' ? [prefixLines(inner, '> ', '>')] : [];
		}
		case 'pre':
			return [codeOf(element)];
		case 'table':
			return [tableOf(element)].filter((table) => table !== '');
		case 'hr':
			return ['---'];
		default:
			return blocksOf(element);
	}
}

// Each item's first paragraph after its marker, its other blocks indented under it; a list of items whose only
// other blocks are lists is tight, as web pages' lists read
function listOf(list: Element): string {
	const isOrdered = list.tagName.toLowerCase() === 'ol';
	let number = Number(list.getAttribute('start') ?? '1') || 1;
	const items: string[] = [];
	for (const item of Array.from(list.children)) {
		if (item.tagName.toLowerCase() !== 'li') {
			continue;
		}
		const box = item.querySelector(
			':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]'
		);
		const task = box != null ? (box.hasAttribute('checked') ? '[x] ' : '[ ] ') : '';
		const marker = isOrdered ? `${number++}. ` : '- ';
		const pad = ' '.repeat(marker.length);
		const blocks = blocksOf(item);
		const first = blocks[0] != null && !LIST_START.test(blocks[0]) ? (blocks.shift() ?? '') : '';
		const isTight = blocks.every((block) => LIST_START.test(block));
		const rest = blocks.map((block) => prefixLines(block, pad, ''));
		const head = `${marker}${task}${prefixLines(first, pad, '').slice(pad.length)}`;
		items.push([head.trimEnd(), ...rest].join(isTight ? '\n' : '\n\n'));
	}
	return items.join('\n');
}

const LIST_START = /^([-*+]|\d+[.)]) /;

function codeOf(pre: Element): string {
	const code = pre.querySelector('code') ?? pre;
	const language = languageOf(code) ?? languageOf(pre) ?? languageOf(pre.parentElement) ?? '';
	const text = (code.textContent ?? '').replace(/\n$/, '');
	const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
	const fence = '`'.repeat(longest + 1);
	return `${fence}${language}\n${text}\n${fence}`;
}

// `language-js` as most pages mark code, `highlight-source-shell` as GitHub's READMEs do
function languageOf(element: Element | null): string | null {
	const classes = element?.getAttribute('class') ?? '';
	const match = /(?:^|\s)(?:language-|lang-|highlight-source-)([\w+#-]+)/.exec(classes);
	return match?.[1] ?? null;
}

// A table with a row of cells per line, the first row its header, as GFM has it; cells spanning more columns are
// read as one cell
function tableOf(table: Element): string {
	const rows = Array.from(table.querySelectorAll('tr')).filter(
		(row) => row.closest('table') === table
	);
	const cells = rows.map((row) =>
		Array.from(row.children)
			.filter((cell) => /^t[dh]$/i.test(cell.tagName))
			.map((cell) => oneLine(inlineOf(Array.from(cell.childNodes))).replace(/\|/g, '\\|'))
	);
	const width = Math.max(0, ...cells.map((row) => row.length));
	if (width === 0) {
		return '';
	}
	const line = (row: string[]): string =>
		`| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
	const [header = [], ...body] = cells;
	return [line(header), `| ${Array(width).fill('---').join(' | ')} |`, ...body.map(line)].join(
		'\n'
	);
}

// MARK: - Inline

function inlineOf(nodes: readonly ChildNode[]): string {
	return nodes
		.map(inlineNode)
		.join('')
		.replace(/[ \t]*\n[ \t]*/g, '\n')
		.replace(/ {2,}/g, ' ');
}

function inlineNode(node: ChildNode): string {
	if (node.nodeType === Node.TEXT_NODE) {
		return escapeText((node.textContent ?? '').replace(/\s+/g, ' '));
	}
	if (!(node instanceof Element) || isDropped(node)) {
		return '';
	}
	const tag = node.tagName.toLowerCase();
	const inner = (): string => inlineOf(Array.from(node.childNodes));
	const style = node.getAttribute('style') ?? '';
	switch (tag) {
		case 'br':
			return '\\\n';
		case 'strong':
			return around(inner(), '**');
		case 'b':
			// Google Docs wraps a whole copy in `<b style="font-weight:normal">`
			return /font-weight:\s*(normal|[1-5]00)\b/.test(style) ? inner() : around(inner(), '**');
		case 'em':
		case 'i':
			return around(inner(), '*');
		case 's':
		case 'del':
		case 'strike':
			return around(inner(), '~~');
		case 'u':
		case 'ins':
			return underline(inner());
		case 'mark':
			return around(inner(), '==');
		case 'code':
		case 'kbd':
		case 'samp':
			return codeSpan(node.textContent ?? '');
		case 'a':
			return linkOf(node, inner());
		case 'img': {
			const src = node.getAttribute('src') ?? '';
			const alt = escapeText(node.getAttribute('alt') ?? '');
			return /^https?:\/\//i.test(src) ? `![${alt}](${destination(src)})` : alt;
		}
		case 'input':
			return '';
		default: {
			// Styles that bold, italicise or strike, as Google Docs and Word mark text
			let text = inner();
			if (/font-weight:\s*(bold|[6-9]00)\b/.test(style)) {
				text = around(text, '**');
			}
			if (/font-style:\s*italic/.test(style)) {
				text = around(text, '*');
			}
			if (/text-decoration[^;]*line-through/.test(style)) {
				text = around(text, '~~');
			}
			// A link's own underline isn't the text's
			if (/text-decoration[^;]*underline/.test(style) && node.closest('a') == null) {
				text = underline(text);
			}
			return text;
		}
	}
}

function linkOf(link: Element, text: string): string {
	const href = (link.getAttribute('href') ?? '').trim();
	if (!/^(https?:\/\/|mailto:)/i.test(href) || text.trim() === '') {
		return text;
	}
	return `[${text}](${destination(href)})`;
}

// Delimiters around text, with its spaces outside them, as emphasis must touch the text it marks
function around(text: string, delimiter: string): string {
	const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
	const [, before = '', inner = '', after = ''] = match ?? [];
	return inner === '' ? text : `${before}${delimiter}${inner}${delimiter}${after}`;
}

// Markdown's underline, the `<u>` tag the crate reads, with spaces outside it as for emphasis
function underline(text: string): string {
	const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
	const [, before = '', inner = '', after = ''] = match ?? [];
	return inner === '' ? text : `${before}<u>${inner}</u>${after}`;
}

function codeSpan(code: string): string {
	const text = code.replace(/\s+/g, ' ');
	if (text.trim() === '') {
		return text;
	}
	const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
	const fence = '`'.repeat(longest + 1);
	const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
	return `${fence}${pad}${text}${pad}${fence}`;
}

function destination(url: string): string {
	return /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url;
}

// Every ASCII character that could start syntax, escaped, so text reads back as the same text
function escapeText(text: string): string {
	return text.replace(/[\\`*_[\]{}<>#+\-.!|~=$@&:]/g, (c) =>
		c === '.' || c === '-' || c === ':' || c === '+' ? c : `\\${c}`
	);
}

// A line of text that would start a block, `- `, `1. `, `+ `, `---` or `:::`, kept as text
function escapeLineStart(line: string): string {
	return line.replace(/^(\d+)([.)] )/, '$1\\$2').replace(/^([-+] |-{3,}|:{3})/, '\\$1');
}

function oneLine(text: string): string {
	return text.replace(/\\\n/g, ' ').replace(/\n/g, ' ').trim();
}

function prefixLines(text: string, prefix: string, blankPrefix: string): string {
	return text
		.split('\n')
		.map((line) => (line === '' ? blankPrefix : `${prefix}${line}`))
		.join('\n');
}

// MARK: - Elements

// A block, or an element of any other kind around blocks, such as GitHub's `<markdown-accessiblity-table>` or Google
// Docs' `<b>` around a whole copy
function isBlock(element: Element): boolean {
	return (
		BLOCK_TAGS.has(element.tagName.toLowerCase()) || element.querySelector(BLOCK_SELECTOR) != null
	);
}

// What a paste never takes: scripts, styles, forms, embeds and the page's own furniture
function isDropped(element: Element): boolean {
	const tag = element.tagName.toLowerCase();
	return DROPPED_TAGS.has(tag) || element.getAttribute('aria-hidden') === 'true';
}

const BLOCK_TAGS = new Set([
	'address',
	'article',
	'aside',
	'blockquote',
	'dd',
	'details',
	'div',
	'dl',
	'dt',
	'figcaption',
	'figure',
	'footer',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'header',
	'hr',
	'li',
	'main',
	'ol',
	'p',
	'pre',
	'section',
	'summary',
	'table',
	'ul'
]);

const BLOCK_SELECTOR = [...BLOCK_TAGS].join(',');

const DROPPED_TAGS = new Set([
	'button',
	'canvas',
	'embed',
	'head',
	'iframe',
	'link',
	'meta',
	'noscript',
	'object',
	'script',
	'select',
	'style',
	'svg',
	'template',
	'textarea',
	'title',
	'video',
	'audio'
]);
