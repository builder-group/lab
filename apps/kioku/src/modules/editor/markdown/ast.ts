/*
 * The trees of `kioku-markdown` under the window's names: the tree `parse_page` reads a page into, the edit tree
 * `serialize_page` writes back, and its answer. Their shapes are generated from the crate's types into `ast.gen.ts`,
 * as serde writes what the window reads and reads what it sends. Spans are byte offsets `[start, end)` into the text
 * that was parsed.
 */
import type {
	Align,
	Anchor,
	Attr,
	Attrs,
	Block_Serialize,
	Document_Serialize,
	EditAttrs_Deserialize,
	EditBlock_Deserialize,
	EditDocument_Deserialize,
	EditInline_Deserialize,
	EditInlineNode_Deserialize,
	EditNode_Deserialize,
	EditRow_Deserialize,
	Inline_Serialize,
	Keep,
	Line_Serialize,
	Output_Serialize,
	Placed_Serialize,
	Row_Serialize,
	Span
} from './ast.gen';

export type TSpan = Span;

// MARK: - Parse

export type TMdDocument = Document_Serialize;
export type TMdBlock = Block_Serialize;
export type TMdInline = Inline_Serialize;
export type TMdLine = Line_Serialize;
export type TMdRow = Row_Serialize;
export type TMdAttrs = Attrs;
export type TMdAttr = Attr;
export type TMdAnchor = Anchor;
export type TAlign = Align;

// MARK: - Serialize

/** A node the person didn't touch, by its span in the page as it was read */
export type TKeep = Keep;
export type TEditDocument = EditDocument_Deserialize;
export type TEditBlock = EditBlock_Deserialize;
/** A changed or new block; `span` names the block it was read as, its origin */
export type TEditNode = EditNode_Deserialize;
export type TEditInline = EditInline_Deserialize;
export type TEditInlineNode = EditInlineNode_Deserialize;
export type TEditAttrs = EditAttrs_Deserialize;
export type TEditRow = EditRow_Deserialize;
/** What `serialize_page` answers: the new text, each block's new span in the shape of the edit tree, the changes */
export type TMdOutput = Output_Serialize;
export type TPlaced = Placed_Serialize;

export function isKeep(node: TEditBlock | TEditInline): node is TKeep {
	return !('type' in node);
}

// MARK: - Helpers

/** An inline node as written content, without spans, for a node that has lost its origin */
export function inlineToEdit(node: TMdInline): TEditInlineNode {
	const children = (nodes: TMdInline[]): TEditInline[] => nodes.map(inlineToEdit);
	switch (node.type) {
		case 'emph':
		case 'strong':
		case 'strike':
		case 'underline':
		case 'highlight':
			return { type: node.type, children: children(node.children) };
		case 'link':
			return {
				type: 'link',
				url: node.url,
				title: node.title,
				autolink: node.autolink,
				children: children(node.children)
			};
		case 'image':
			return { type: 'image', url: node.url, title: node.title, children: children(node.children) };
		case 'wiki_link':
			return {
				type: 'wiki_link',
				target: node.target,
				heading: node.heading,
				embed: node.embed,
				children: children(node.children)
			};
		case 'date':
			return { type: 'date', start: node.start, end: node.end };
		case 'span':
			return {
				type: 'span',
				attrs: { entries: node.attrs.entries },
				children: children(node.children)
			};
		case 'math':
			return { type: 'math', text: node.text, display: node.display };
		case 'text':
		case 'code':
		case 'html':
		case 'comment':
		case 'footnote':
			return { type: node.type, text: node.text };
		case 'soft_break':
		case 'line_break':
			return { type: node.type };
	}
}

/** A block as written content, without spans below its own origin, for a block the editor can't edit */
export function blockToEdit(block: TMdBlock): TEditNode {
	const inline = (nodes: TMdInline[]): TEditInline[] => nodes.map(inlineToEdit);
	const children = (blocks: TMdBlock[]): TEditBlock[] => blocks.map(blockToEdit);
	const attrs = (a: TMdAttrs | null | undefined): TEditAttrs | undefined =>
		a != null ? { entries: a.entries } : undefined;
	switch (block.type) {
		case 'paragraph':
			return { type: 'paragraph', content: inline(block.content), attrs: attrs(block.attrs) };
		case 'heading':
			return {
				type: 'heading',
				level: block.level,
				setext: block.setext,
				content: inline(block.content),
				attrs: attrs(block.attrs)
			};
		case 'item':
			return {
				type: 'item',
				list: block.list.kind,
				number: block.number,
				task: block.task?.checked,
				attrs: attrs(block.attrs),
				children: children(block.children)
			};
		case 'quote':
			return { type: 'quote', attrs: attrs(block.attrs), children: children(block.children) };
		case 'callout':
			return {
				type: 'callout',
				kind: block.kind,
				metadata: block.metadata,
				fold: block.fold,
				title: block.title != null ? inline(block.title.content) : undefined,
				attrs: attrs(block.attrs),
				children: children(block.children)
			};
		case 'container':
			return {
				type: 'container',
				name: block.name,
				title: block.title != null ? inline(block.title.content) : undefined,
				attrs: attrs(block.attrs),
				closed: block.closed,
				children: children(block.children)
			};
		case 'code':
			return { type: 'code', info: block.info, text: block.text, closed: block.closed };
		case 'fenced_block':
			return {
				type: 'fenced_block',
				name: block.name,
				version: block.version,
				attrs: attrs(block.attrs),
				text: block.text,
				closed: block.closed
			};
		case 'math':
			return { type: 'math', text: block.text, closed: block.closed };
		case 'table':
			return {
				type: 'table',
				align: block.align,
				rows: block.rows.map((row) => ({
					cells: row.cells.map((cell) => ({ content: inline(cell.content) }))
				}))
			};
		case 'rule':
			return { type: 'rule' };
		case 'html':
		case 'comment':
		case 'footnote':
		case 'definition':
		case 'anchor_line':
			return { type: block.type, text: block.text };
	}
}
