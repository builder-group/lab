import {
	Fragment,
	DOMParser as SchemaParser,
	type Node,
	type TagParseRule
} from 'prosemirror-model';
import type { TMdInline } from '../markdown/ast';
import { isOpenable } from '../model/href';
import { newLineKey, nodeType, schema } from '../model/schema';
import { newBlock } from '../ops/blocks';
import { withDefaults, type BlockRegistry } from '../spec/registry';
import type { TBlockAttrs } from '../spec/types';

/**
 * A web page's copied HTML as the editor's blocks, so a paste keeps its structure as Notion's does: headings, lists
 * with their nesting and to-dos, quotes, code with its language, simple tables, rules, web images, and bold, italic,
 * strikethrough, underline, code, highlights and web links in text. Everything else is read as its text: styles,
 * classes, scripts, forms and embeds are never carried over, and only `http`, `https` and `mailto` links are kept.
 * A line break alone between blocks, as other apps write an empty line, is one; at either end it is dropped. Text is
 * read by ProseMirror's parser into the editor's schema, and the blocks are new to the page, so the Markdown engine
 * writes them as it writes any typing: what reads as syntax in text is escaped by the one serializer.
 */
export function htmlToBlocks(html: string, registry: BlockRegistry): Node[] {
	const document = new DOMParser().parseFromString(html, 'text/html');
	clean(document.body);
	const blocks = new HtmlBlocks(registry).blocksOf(document.body);
	const isEmptyLine = (block: Node): boolean =>
		registry.isDefault(block.attrs['kind']) &&
		block.childCount === 1 &&
		block.firstChild?.childCount === 0;
	const first = blocks.findIndex((block) => !isEmptyLine(block));
	const last = blocks.findLastIndex((block) => !isEmptyLine(block));
	return first < 0 ? [] : blocks.slice(first, last + 1);
}

class HtmlBlocks {
	constructor(private readonly registry: BlockRegistry) {}

	// The blocks of an element's children
	blocksOf(parent: Element): Node[] {
		const blocks: Node[] = [];
		let inline: ChildNode[] = [];
		const flush = (): void => {
			const block = this.paragraph(inline);
			if (block != null) {
				blocks.push(block);
			}
			inline = [];
		};
		for (const child of Array.from(parent.childNodes)) {
			if (!(child instanceof Element) || !isBlock(child)) {
				inline.push(child);
				continue;
			}
			flush();
			blocks.push(...this.blockOf(child));
		}
		flush();
		return blocks;
	}

	private blockOf(element: Element): Node[] {
		const tag = element.tagName.toLowerCase();
		switch (tag) {
			case 'h1':
			case 'h2':
			case 'h3':
			case 'h4':
			case 'h5':
			case 'h6': {
				const line = withoutWholeBold(this.line(Array.from(element.childNodes)));
				// Kioku's headings go to level 3, as Notion's do
				const level = Math.min(3, Number(tag[1]));
				return line.childCount > 0
					? [newBlock(this.registry.require('heading'), { level }, line.content)]
					: [];
			}
			case 'ul':
			case 'ol':
				return this.listOf(element);
			case 'blockquote': {
				const inner = this.blocksOf(element);
				return inner.length > 0 ? [this.withChildren('quote', {}, inner)] : [];
			}
			case 'pre':
				return [this.codeOf(element)];
			case 'table':
				return this.tableOf(element);
			case 'hr':
				return [newBlock(this.registry.require('divider'))];
			default:
				return this.blocksOf(element);
		}
	}

	// A paragraph of inline nodes, an image block when it holds a web image alone, an empty line for nothing but line
	// breaks; `null` for nothing but spaces
	private paragraph(nodes: readonly ChildNode[]): Node | null {
		const line = this.line(nodes);
		if (line.childCount === 0) {
			return null;
		}
		const only = line.childCount === 1 ? line.firstChild : null;
		const md = only?.type.name === 'inline_atom' ? (only.attrs['md'] as TMdInline) : null;
		if (md?.type === 'image') {
			const attrs = { src: md.url, alt: only?.attrs['label'] as string, title: md.title ?? '' };
			const spec = this.registry.claimWith(this.registry.require('image'), attrs);
			return newBlock(spec, attrs);
		}
		const isEmptyLine = line.content.content.every((node) => node.type.name === 'hard_break');
		return newBlock(this.registry.defaultBlock, {}, isEmptyLine ? Fragment.empty : line.content);
	}

	// Inline nodes as a line, read by ProseMirror's parser with the marks below
	private line(nodes: readonly ChildNode[]): Node {
		const box = (nodes[0]?.ownerDocument ?? document).createElement('div');
		box.append(...nodes.map((node) => node.cloneNode(true)));
		return INLINE.parse(box, { topNode: nodeType('line').create({ key: newLineKey() }) });
	}

	// Each item a block, its first paragraph its line and its other blocks nested under it
	private listOf(list: Element): Node[] {
		const isOrdered = list.tagName.toLowerCase() === 'ol';
		let number = Number(list.getAttribute('start') ?? '1') || 1;
		const items: Node[] = [];
		for (const item of Array.from(list.children)) {
			if (item.tagName.toLowerCase() !== 'li') {
				continue;
			}
			const box = item.querySelector(
				':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]'
			);
			const kind = box != null ? 'todo' : isOrdered ? 'numbered' : 'bullet';
			const attrs: TBlockAttrs =
				box != null ? { checked: box.hasAttribute('checked') } : isOrdered ? { number } : {};
			if (isOrdered) {
				number++;
			}
			items.push(this.withChildren(kind, attrs, this.blocksOf(item)));
		}
		return items;
	}

	// A block of `kind` whose line is the first of `blocks` when it is a paragraph, with the rest nested under it
	private withChildren(kind: string, attrs: TBlockAttrs, blocks: readonly Node[]): Node {
		const spec = this.registry.require(kind);
		const [first, ...rest] = blocks;
		const isLine = this.registry.isDefault(first?.attrs['kind']) && first?.childCount === 1;
		const line = isLine ? first.child(0) : nodeType('line').create({ key: newLineKey() });
		const nested = isLine ? rest : blocks;
		const content =
			nested.length > 0 ? [line, nodeType('group').create(null, [...nested])] : [line];
		return nodeType('block').create({ kind: spec.id, data: withDefaults(spec, attrs) }, content);
	}

	private codeOf(pre: Element): Node {
		const code = pre.querySelector('code') ?? pre;
		const language = languageOf(code) ?? languageOf(pre) ?? languageOf(pre.parentElement) ?? '';
		const text = (code.textContent ?? '').replace(/\n$/, '');
		const spec = this.registry.codeSpec(language) ?? this.registry.require('code');
		return newBlock(
			spec,
			{ info: language },
			text !== '' ? Fragment.from(schema.text(text)) : Fragment.empty
		);
	}

	// A table with a row of cells per row, the first row its header, as GFM has it; a cell spanning more columns is
	// read as one cell, and a cell's lines as one line
	private tableOf(table: Element): Node[] {
		const rows = Array.from(table.querySelectorAll('tr'))
			.filter((row) => row.closest('table') === table)
			.map((row) => Array.from(row.children).filter((cell) => /^t[dh]$/i.test(cell.tagName)));
		const width = Math.max(0, ...rows.map((row) => row.length));
		if (width === 0) {
			return [];
		}
		const cellOf = (cell: Element | undefined): Node => {
			if (cell == null) {
				return nodeType('table_cell').create({ key: newLineKey() });
			}
			const line = this.line(Array.from(cell.childNodes));
			const content: Node[] = [];
			line.forEach((node) =>
				content.push(node.type.name === 'hard_break' ? schema.text(' ', node.marks) : node)
			);
			return nodeType('table_cell').create({ key: newLineKey() }, content);
		};
		const spec = this.registry.require('table');
		const content = nodeType('table').create(
			{ align: Array.from({ length: width }, () => 'none') },
			rows.map((row) =>
				nodeType('table_row').create(
					null,
					Array.from({ length: width }, (_, i) => cellOf(row[i]))
				)
			)
		);
		return [nodeType('block').create({ kind: spec.id, data: withDefaults(spec) }, content)];
	}
}

// MARK: - Inline

/**
 * How text and its formatting read, by ProseMirror's parser into the editor's marks: tags, and the styles Google Docs
 * and Word mark text with. A link's own underline isn't the text's, see `clean`.
 */
const INLINE = new SchemaParser(schema, [
	{ tag: 'input', ignore: true },
	{ tag: 'br', node: 'hard_break' },
	{ tag: 'img', node: 'inline_atom', getAttrs: imageAtom },
	{ tag: 'a[href]', mark: 'link', getAttrs: linkAttrs },
	{ tag: 'strong', mark: 'strong' },
	// Google Docs wraps a whole copy in `<b style="font-weight:normal">`
	{
		tag: 'b',
		mark: 'strong',
		getAttrs: (b) =>
			/font-weight:\s*(normal|[1-5]00)\b/.test(b.getAttribute('style') ?? '') ? false : null
	},
	{
		style: 'font-weight',
		mark: 'strong',
		getAttrs: (v) => (/^(bold|[6-9]00)$/.test(v.trim()) ? null : false)
	},
	...tags(['em', 'i'], 'em'),
	{ style: 'font-style', mark: 'em', getAttrs: (v) => (v.trim() === 'italic' ? null : false) },
	...tags(['s', 'del', 'strike'], 'strike'),
	...decorations('line-through', 'strike'),
	...tags(['u', 'ins'], 'underline'),
	...decorations('underline', 'underline'),
	{ tag: 'mark', mark: 'highlight' },
	...tags(['code', 'kbd', 'samp'], 'code')
]);

function tags(names: string[], mark: string): TagParseRule[] {
	return names.map((tag) => ({ tag, mark }));
}

function decorations(
	line: string,
	mark: string
): { style: string; mark: string; getAttrs: (v: string) => null | false }[] {
	return ['text-decoration', 'text-decoration-line'].map((style) => ({
		style,
		mark,
		getAttrs: (value: string) => (value.includes(line) ? null : false)
	}));
}

// A web, email or phone link's mark; other links, and links without text, are read as their text
function linkAttrs(link: HTMLElement): { url: string } | false {
	const href = (link.getAttribute('href') ?? '').trim();
	const isKept = isOpenable(href) && (link.textContent ?? '').trim() !== '';
	return isKept ? { url: href } : false;
}

// A web image in text, kept as written as the engine reads one; `clean` turns every other image into its alt text
function imageAtom(image: HTMLElement): { md: TMdInline; label: string } {
	const alt = image.getAttribute('alt') ?? '';
	const at: [number, number] = [0, 0];
	const md: TMdInline = {
		type: 'image',
		url: image.getAttribute('src') ?? '',
		children: alt !== '' ? [{ type: 'text', text: alt, span: at }] : [],
		span: at
	};
	return { md, label: alt };
}

// A line without the bold a heading copied as a style has, as Chrome copies a heading's weight
function withoutWholeBold(line: Node): Node {
	const strong = schema.marks['strong'];
	let isWhole = line.childCount > 0;
	line.forEach((node) => {
		isWhole &&= !node.isText || strong?.isInSet(node.marks) != null;
	});
	if (!isWhole || strong == null) {
		return line;
	}
	const content: Node[] = [];
	line.forEach((node) => content.push(node.mark(strong.removeFromSet(node.marks))));
	return line.copy(Fragment.from(content));
}

// MARK: - Elements

/**
 * Takes out what a paste never takes, scripts, styles, forms, embeds and the page's own furniture; turns images that
 * aren't on the web into their alt text; and drops the underline a link's styles give its text
 */
function clean(body: HTMLElement): void {
	for (const element of Array.from(body.querySelectorAll('*'))) {
		const tag = element.tagName.toLowerCase();
		if (DROPPED_TAGS.has(tag) || element.getAttribute('aria-hidden') === 'true') {
			element.remove();
		} else if (tag === 'img' && !/^https?:\/\//i.test(element.getAttribute('src') ?? '')) {
			element.replaceWith(element.getAttribute('alt') ?? '');
		} else if (element.closest('a') != null && element.hasAttribute('style')) {
			const style = element.getAttribute('style') ?? '';
			element.setAttribute('style', style.replace(/text-decoration[^;]*underline[^;]*;?/g, ''));
		}
	}
}

// `language-js` as most pages mark code, `highlight-source-shell` as GitHub's READMEs do
function languageOf(element: Element | null): string | null {
	const classes = element?.getAttribute('class') ?? '';
	const match = /(?:^|\s)(?:language-|lang-|highlight-source-)([\w+#-]+)/.exec(classes);
	return match?.[1] ?? null;
}

// A block, or an element of any other kind around blocks, such as GitHub's `<markdown-accessiblity-table>` or Google
// Docs' `<b>` around a whole copy
function isBlock(element: Element): boolean {
	return (
		BLOCK_TAGS.has(element.tagName.toLowerCase()) || element.querySelector(BLOCK_SELECTOR) != null
	);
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
