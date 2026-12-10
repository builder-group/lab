import type { Node } from 'prosemirror-model';
import type {
	TMdAttr,
	TMdAttrs,
	TMdBlock,
	TMdDocument,
	TMdInline,
	TMdLine,
	TMdRow,
	TSpan
} from '../markdown/ast';
import {
	attrsSig,
	entryAttrs,
	nativeOf,
	SHOW_KEY,
	withDefaults,
	type BlockRegistry
} from '../spec/registry';
import type { TBlockAttrs, TBlockDefinition } from '../spec/types';
import { lineStartAt, sliceBytes, spanText } from './bytes';
import { readInlines } from './inline';
import { newLineKey, nodeType, schema, type TBlockNodeAttrs } from './schema';

/**
 * The editor's document for a page's Markdown tree. Each block remembers its span and how it was written, each line
 * its span, and each inline piece its origin, so a save writes untouched parts as their bytes. Blocks no spec claims,
 * such as raw HTML, become `source` blocks that show and keep their bytes.
 */
export function readDocument(
	document: TMdDocument,
	text: string,
	registry: BlockRegistry,
	rev: number
): Node {
	const blocks = document.blocks.map((block) => readBlock(block, text, registry, rev));
	return nodeType('doc').create(
		null,
		blocks.length > 0 ? blocks : [emptyBlock(registry.defaultBlock.id)]
	);
}

/** A block of the tree of `text`, revision `rev` of the page's text, which its spans and its lines' refer to */
export function readBlock(
	block: TMdBlock,
	text: string,
	registry: BlockRegistry,
	rev: number
): Node {
	readRev = rev;
	const spec = registry.claim(block);
	if (spec == null) {
		return sourceBlock(block, text);
	}
	const children = (blocks: readonly TMdBlock[]): Node[] =>
		blocks.map((b) => readBlock(b, text, registry, rev));
	const make = (
		attrs: Partial<TBlockNodeAttrs>,
		first: Node,
		nested: readonly TMdBlock[]
	): Node => {
		// A synced block's line never shows, so one holding nothing yet holds an empty line, which takes the caret and
		// writes nothing
		const held =
			nested.length > 0
				? children(nested)
				: spec.traits?.synced === true
					? [emptyBlock(registry.defaultBlock.id)]
					: [];
		const content = held.length > 0 ? [first, nodeType('group').create(null, held)] : [first];
		return nodeType('block').create(
			{ kind: spec.id, span: block.span, rev, read: spec.id, anchor: anchorOf(block), ...attrs },
			content
		);
	};
	if (nativeOf(spec) === 'image' && block.type === 'paragraph') {
		const image = block.content.find((node) => node.type === 'image');
		const alt = image?.type === 'image' ? plainText(image.children) : '';
		const native = {
			src: image?.type === 'image' ? image.url : '',
			alt,
			title: image?.type === 'image' ? (image.title ?? '') : ''
		};
		return make(attrsOf(spec, native, block.attrs), nodeType('atom').create(), []);
	}
	const isLink = nativeOf(spec) === 'link';
	if ((isLink || nativeOf(spec) === 'file') && block.type === 'paragraph') {
		const link = block.content.find((node) => node.type === 'link');
		const name = link?.type === 'link' ? plainText(link.children) : '';
		const native = {
			src: link?.type === 'link' ? link.url : '',
			// A bare address says no name of its own
			name: isLink && link?.type === 'link' && name === link.url ? '' : name,
			title: link?.type === 'link' ? (link.title ?? '') : ''
		};
		return make(attrsOf(spec, native, block.attrs), nodeType('atom').create(), []);
	}
	if (nativeOf(spec) === 'embed' && block.type === 'paragraph') {
		const link = block.content.find((node) => node.type === 'wiki_link');
		const heading = link?.type === 'wiki_link' ? (link.heading ?? '') : '';
		const native = {
			target: link?.type === 'wiki_link' ? link.target.trim() : '',
			block: heading.startsWith('^') ? heading.slice(1) : ''
		};
		return make(attrsOf(spec, native, null), nodeType('atom').create(), []);
	}
	switch (block.type) {
		case 'paragraph':
			return make(attrsOf(spec, {}, block.attrs), lineOf(block.span, block.content), []);
		case 'heading':
			return make(
				{
					...attrsOf(spec, { level: block.level }, block.attrs),
					form: { setext: block.setext === true }
				},
				lineOf(block.span, block.content),
				[]
			);
		case 'item': {
			const native =
				block.task != null
					? { checked: block.task.checked }
					: block.number != null
						? { number: block.number }
						: {};
			return firstLineBlock(spec, native, block.children, block.attrs, make);
		}
		case 'quote':
			return firstLineBlock(spec, {}, block.children, block.attrs, make);
		case 'callout': {
			const form = { metadata: block.metadata, fold: block.fold };
			const attrs = calloutAttrs(spec, block.kind, block.metadata, block.attrs);
			if (block.title != null) {
				return make({ ...attrs, form, lineFrom: 'title' }, titleLine(block.title), block.children);
			}
			const [first, ...rest] = block.children;
			const isLine = first?.type === 'paragraph';
			return make(
				{
					...attrs,
					form: { ...form, lineAttrs: isLine ? first.attrs : undefined },
					lineFrom: 'child'
				},
				isLine ? lineOf(first.span, first.content) : emptyLine(),
				isLine ? rest : block.children
			);
		}
		case 'container':
			return make(
				{
					...attrsOf(spec, {}, block.attrs),
					// The name it was read with is written back, see `nameWritten`
					form: { closed: block.closed, name: block.name },
					lineFrom: 'title'
				},
				block.title != null ? titleLine(block.title) : emptyLine(),
				block.children
			);
		case 'code':
			return make(
				// The info string as written, the attributes in it too, which the crate writes in place of those read
				attrsOf(spec, { info: block.info ?? '' }, block.attrs),
				nodeType('code_text').create(null, codeText(block.text)),
				[]
			);
		case 'math':
			return make(
				{ data: withDefaults(spec) },
				nodeType('code_text').create(null, codeText(block.text)),
				[]
			);
		case 'table': {
			const rows = block.rows;
			// A table whose rows hold more than their cells, such as cells beyond the header's, is edited as its source
			const isCells = rows.every(
				(row) => row.cells.length <= block.align.length && isCellsOnly(text, row)
			);
			if (!isCells) {
				return make(
					{ data: withDefaults(spec), md: block },
					nodeType('code_text').create(null, codeText(unprefixed(text, block.span))),
					[]
				);
			}
			return make({ data: withDefaults(spec), md: block }, tableOf(block.align, rows), []);
		}
		case 'fenced_block':
			return make(
				{ ...attrsOf(spec, {}, block.attrs), form: { name: block.name } },
				nodeType('atom').create({ text: block.text }),
				[]
			);
		case 'rule':
			return make({ data: {} }, nodeType('atom').create(), []);
		default:
			return sourceBlock(block, text);
	}
}

/** The id of the anchor ending a block's lead line, `null` for a block without one or of a kind that takes none */
function anchorOf(block: TMdBlock): string | null {
	return 'anchor' in block ? (block.anchor?.id ?? null) : null;
}

/** A table's rows and cells, each with its span; rows shorter than the header get empty cells, which count as new */
function tableOf(align: readonly string[], rows: readonly TMdRow[]): Node {
	const columns = align.length;
	return nodeType('table').create(
		{ align: [...align] },
		rows.map((row) => {
			const cells = row.cells.slice(0, columns).map((cell) => {
				const key = newLineKey();
				return nodeType('table_cell').create(
					{ span: cell.span, rev: readRev, key },
					readInlines(cell.content, cell.span[0], key)
				);
			});
			while (cells.length < columns) {
				cells.push(nodeType('table_cell').create({ key: newLineKey() }));
			}
			const isFull = row.cells.length === columns;
			// A short row is written out with its new cells, so it can't be copied as it was
			return nodeType('table_row').create({ span: row.span, rev: isFull ? readRev : -1 }, cells);
		})
	);
}

/**
 * Whether a row's bytes are its cells and the pipes and spaces between them, so writing its cells back loses nothing
 */
function isCellsOnly(text: string, row: TMdRow): boolean {
	let at = row.span[0];
	const gaps: string[] = [];
	for (const cell of row.cells) {
		gaps.push(sliceBytes(text, at, cell.span[0]));
		at = cell.span[1];
	}
	gaps.push(sliceBytes(text, at, row.span[1]));
	return gaps.every((gap, index) => {
		const pipes = gap.split('|').length - 1;
		const isEdge = index === 0 || index === gaps.length - 1;
		return /^[ \t|]*$/.test(gap) && (isEdge ? pipes <= 1 : pipes === 1);
	});
}

/**
 * A list item or quote: its first paragraph is its line, the rest its nested blocks. The attributes ending that
 * paragraph are the item's or quote's, as the crate reads them.
 */
function firstLineBlock(
	spec: TBlockDefinition,
	native: TBlockAttrs,
	blocks: readonly TMdBlock[],
	attrs: TMdAttrs | null | undefined,
	make: (attrs: Partial<TBlockNodeAttrs>, first: Node, nested: readonly TMdBlock[]) => Node
): Node {
	const [first, ...rest] = blocks;
	if (first?.type === 'paragraph') {
		return make(
			{ ...attrsOf(spec, native, attrs), lineFrom: 'child' },
			lineOf(first.span, first.content),
			rest
		);
	}
	return make({ ...attrsOf(spec, native, attrs), lineFrom: 'child' }, emptyLine(), blocks);
}

/**
 * A callout's attributes. Obsidian's color form, `[!note|red]`, is its background unless `{background=…}` says
 * otherwise, and stays the form it is written in, see the callout in write.ts.
 */
function calloutAttrs(
	spec: TBlockDefinition,
	kind: string,
	metadata: string | null | undefined,
	attrs: TMdAttrs | null | undefined
): Partial<TBlockNodeAttrs> {
	const read = attrsOf(spec, { kind }, attrs);
	if (metadata == null || !isMetadataColor(metadata) || read.data?.['background'] != null) {
		return read;
	}
	const data = { ...read.data, background: metadata };
	const origin = read.attrsOrigin;
	return {
		...read,
		data,
		attrsOrigin:
			origin != null ? { ...origin, sig: attrsSig(spec, { ...data }, read.extra ?? []) } : null
	};
}

/** Whether a callout's `|metadata` is one of Notion's colors, which Obsidian reads as the callout's color */
export function isMetadataColor(metadata: string): boolean {
	return METADATA_COLORS.has(metadata.trim().toLowerCase());
}

const METADATA_COLORS = new Set([
	'gray',
	'brown',
	'orange',
	'yellow',
	'green',
	'blue',
	'purple',
	'pink',
	'red'
]);

/** The block's attributes: native ones, then `{key=value}` ones the spec reads, the rest kept as written */
function attrsOf(
	spec: TBlockDefinition,
	native: TBlockAttrs,
	attrs: TMdAttrs | null | undefined
): Partial<TBlockNodeAttrs> {
	const { data, extra } = splitEntries(spec, attrs?.entries ?? []);
	return {
		data: withDefaults(spec, { ...native, ...data }),
		extra,
		attrsOrigin:
			attrs != null
				? { span: attrs.span, entries: attrs.entries, sig: attrsSig(spec, data, extra) }
				: null
	};
}

/** `{…}` entries as the spec's attributes, and the entries it doesn't read */
function splitEntries(
	spec: TBlockDefinition,
	entries: readonly TMdAttr[]
): { data: TBlockAttrs; extra: TMdAttr[] } {
	const known = entryAttrs(spec);
	const data: TBlockAttrs = {};
	const extra: TMdAttr[] = [];
	for (const entry of entries) {
		const { key, value } = entry;
		if (key === SHOW_KEY && nativeOf(spec) === 'link') {
			// The block's kind, which the writer gives back
			continue;
		}
		if (key != null && value != null && known.includes(key)) {
			const type = spec.attrs?.[key]?.type;
			data[key] = type === 'number' ? Number(value) : type === 'boolean' ? value === 'true' : value;
		} else {
			extra.push(entry);
		}
	}
	return { data, extra };
}

// The revision the block being read belongs to, set by `readBlock` for the lines it makes
let readRev = 0;

function lineOf(span: TSpan, content: readonly TMdInline[]): Node {
	const key = newLineKey();
	return nodeType('line').create({ span, key, rev: readRev }, readInlines(content, span[0], key));
}

function titleLine(title: TMdLine): Node {
	return lineOf(title.span, title.content);
}

export function emptyLine(): Node {
	return nodeType('line').create({ span: null, key: newLineKey() });
}

/** An empty block of `kind` with a line, the registry's default block for an empty line of text */
export function emptyBlock(kind: string, data: TBlockAttrs = {}): Node {
	return nodeType('block').create({ kind, data }, emptyLine());
}

function codeText(text: string): Node | null {
	const body = text.endsWith('\n') ? text.slice(0, -1) : text;
	return body !== '' ? schema.text(body) : null;
}

/** The plain text of inline nodes, as an image's alt text or a page link's label reads */
export function plainText(nodes: readonly TMdInline[]): string {
	return nodes
		.map((node) =>
			node.children != null
				? plainText(node.children)
				: node.text != null
					? node.text
					: node.type === 'date'
						? `@${node.value}`
						: ' '
		)
		.join('');
}

/**
 * A block's bytes without its container's prefix on the lines after the first, such as `> ` in a quote, so its
 * source reads as it would at the top level
 */
function unprefixed(text: string, span: TSpan): string {
	const prefix = sliceBytes(text, lineStartAt(text, span[0]), span[0]);
	const lines = spanText(text, span).split('\n');
	return lines
		.map((line, index) => (index > 0 && line.startsWith(prefix) ? line.slice(prefix.length) : line))
		.join('\n');
}

function sourceBlock(block: TMdBlock, text: string): Node {
	return nodeType('block').create(
		{ kind: 'source', span: block.span, rev: readRev, read: 'source', md: block },
		nodeType('atom').create({ text: spanText(text, block.span) })
	);
}

/** Whether the spec's native form reads its line from a child block, as list items and quotes do */
export function isChildLine(spec: TBlockDefinition | null, lineFrom: string | null): boolean {
	if (spec == null) {
		return false;
	}
	const native = nativeOf(spec);
	return native === 'item' || native === 'quote' || (native === 'callout' && lineFrom !== 'title');
}
