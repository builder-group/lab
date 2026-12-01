/*
 * The JSON shapes of `kioku-markdown`: the tree `parse_page` reads a page into, the edit tree `serialize_page` writes
 * back, and its answer. They mirror `crates/kioku-markdown/src/ast.rs`, `edit.rs` and `serialize/mod.rs`; the crate's
 * README describes them. Spans are byte offsets `[start, end)` into the text that was parsed.
 *
 * Note: written by hand until the crate derives specta types; the commands pass the trees as JSON text meanwhile
 */

export type TSpan = [number, number];

// MARK: - Parse

export interface TMdDocument {
	frontmatter?: { span: TSpan; yaml: TSpan };
	/** The body's first block when it's a level-1 heading, which titles a page without `title:` */
	leading_heading?: { span: TSpan; text: string };
	blocks: TMdBlock[];
}

/** A block anchor, ` ^id`, kept and not shown */
export interface TMdAnchor {
	span: TSpan;
	id: string;
}

export type TMdBlock = { span: TSpan } & (
	| { type: 'paragraph'; content: TMdInline[]; attrs?: TMdAttrs; anchor?: TMdAnchor }
	| {
			type: 'heading';
			level: number;
			setext?: boolean;
			content: TMdInline[];
			attrs?: TMdAttrs;
			anchor?: TMdAnchor;
	  }
	| {
			type: 'item';
			list: {
				span: TSpan;
				kind: 'bullet' | 'ordered';
				delimiter: string;
				start?: number;
				tight: boolean;
			};
			marker: TSpan;
			number?: number;
			task?: { span: TSpan; checked: boolean };
			indent: number;
			lead?: number;
			/** The attributes ending its first paragraph */
			attrs?: TMdAttrs;
			anchor?: TMdAnchor;
			children: TMdBlock[];
	  }
	| { type: 'quote'; attrs?: TMdAttrs; anchor?: TMdAnchor; children: TMdBlock[] }
	| {
			type: 'callout';
			kind: string;
			metadata?: string;
			fold?: string;
			title?: TMdLine;
			attrs?: TMdAttrs;
			anchor?: TMdAnchor;
			children: TMdBlock[];
	  }
	| {
			type: 'container';
			name: string;
			fence: number;
			title?: TMdLine;
			attrs?: TMdAttrs;
			anchor?: TMdAnchor;
			closed: boolean;
			children: TMdBlock[];
	  }
	| {
			type: 'code';
			info?: string;
			lang?: string;
			attrs?: TMdAttrs;
			anchor?: TMdAnchor;
			fenced: boolean;
			closed?: boolean;
			source: TSpan;
			text: string;
	  }
	| {
			type: 'fenced_block';
			/** The family after `kioku-`, or a third party's whole identity */
			name: string;
			/** The `@N` written; without one it reads as the current version */
			version?: number;
			attrs?: TMdAttrs;
			anchor?: TMdAnchor;
			info?: string;
			closed?: boolean;
			source: TSpan;
			text: string;
	  }
	| { type: 'math'; closed?: boolean; source: TSpan; text: string }
	| { type: 'table'; align: string[]; rows: TMdRow[] }
	| { type: 'rule' }
	| { type: 'html'; text: string }
	// The reserved blocks, kept as written: a block comment, a footnote definition, a link reference definition and
	// an anchor line
	| { type: 'comment'; text: string; closed?: boolean }
	| { type: 'footnote'; label: string; text: string }
	| { type: 'definition'; text: string }
	| { type: 'anchor_line'; id: string; text: string }
);

export interface TMdLine {
	span: TSpan;
	content: TMdInline[];
}

export interface TMdAttrs {
	span: TSpan;
	entries: TMdAttr[];
}

export type TMdAttr = { key: string; value: string } | { class: string } | { id: string };

export type TMdInline = { span: TSpan } & (
	| { type: 'text'; text: string }
	| { type: 'soft_break' }
	| { type: 'line_break' }
	| { type: 'code'; text: string }
	| { type: 'emph' | 'strong' | 'strike' | 'underline' | 'highlight'; children: TMdInline[] }
	| { type: 'link'; url: string; title?: string; autolink?: boolean; children: TMdInline[] }
	| { type: 'image'; url: string; title?: string; children: TMdInline[] }
	| { type: 'wiki_link'; target: string; heading?: string; embed?: boolean; children: TMdInline[] }
	| { type: 'date'; value: string; start?: string; end?: string }
	| { type: 'span'; attrs: TMdAttrs; children: TMdInline[] }
	| { type: 'math'; text: string; display?: boolean }
	| { type: 'html'; text: string }
	// Reserved, kept as written: a comment in a line, `%%…%%`, and a footnote reference, `[^1]`
	| { type: 'comment' | 'footnote'; text: string }
);

// MARK: - Serialize

/** A node the person didn't touch, by its span in the page as it was read */
export interface TKeep {
	span: TSpan;
}

export interface TEditDocument {
	frontmatter?: TKeep | { yaml: string };
	blocks: TEditBlock[];
}

export type TEditBlock = TKeep | TEditNode;

/** A changed or new block; `span` names the block it was read as, its origin */
export type TEditNode = { span?: TSpan } & (
	| { type: 'paragraph'; content: TEditInline[]; attrs?: TEditAttrs }
	| { type: 'heading'; level: number; setext?: boolean; content: TEditInline[]; attrs?: TEditAttrs }
	| {
			type: 'item';
			list: 'bullet' | 'ordered';
			number?: number;
			task?: boolean;
			/** Written at the end of its first paragraph */
			attrs?: TEditAttrs;
			children: TEditBlock[];
	  }
	| { type: 'quote'; attrs?: TEditAttrs; children: TEditBlock[] }
	| {
			type: 'callout';
			kind: string;
			metadata?: string;
			fold?: string;
			title?: TEditInline[];
			attrs?: TEditAttrs;
			children: TEditBlock[];
	  }
	| {
			type: 'container';
			name: string;
			title?: TEditInline[];
			attrs?: TEditAttrs;
			closed?: boolean;
			children: TEditBlock[];
	  }
	| { type: 'code'; info?: string; text: string; closed?: boolean }
	| {
			type: 'fenced_block';
			name: string;
			/** Without one, the family's current version */
			version?: number;
			attrs?: TEditAttrs;
			text: string;
			closed?: boolean;
	  }
	| { type: 'math'; text: string; closed?: boolean }
	| { type: 'table'; align: string[]; rows: TEditRow[] }
	| { type: 'rule' }
	| { type: 'html' | 'comment' | 'footnote' | 'definition' | 'anchor_line'; text: string }
);

export interface TEditAttrs {
	span?: TSpan;
	entries: TMdAttr[];
}

export type TEditInline = TKeep | TEditInlineNode;

export type TEditInlineNode = { span?: TSpan } & (
	| { type: 'text'; text: string }
	| { type: 'soft_break' }
	| { type: 'line_break' }
	| { type: 'code'; text: string }
	| { type: 'emph' | 'strong' | 'strike' | 'underline' | 'highlight'; children: TEditInline[] }
	| { type: 'link'; url: string; title?: string; autolink?: boolean; children: TEditInline[] }
	| { type: 'image'; url: string; title?: string; children: TEditInline[] }
	| {
			type: 'wiki_link';
			target: string;
			heading?: string;
			embed?: boolean;
			children: TEditInline[];
	  }
	| { type: 'date'; value: string }
	| { type: 'span'; attrs: TEditAttrs; children: TEditInline[] }
	| { type: 'math'; text: string; display?: boolean }
	| { type: 'html' | 'comment' | 'footnote'; text: string }
);

/** What `serialize_page` answers: the new text, each block's new span in the shape of the edit tree, the changes */
export interface TMdOutput {
	text: string;
	frontmatter?: TSpan;
	blocks: TPlaced[];
	changes: { original: TSpan; output: TSpan }[];
}

/** A table row: `{span}` to copy it, or its cells, each naming the cell it was read as */
export type TEditRow = TKeep | { span?: TSpan; cells: { span?: TSpan; content: TEditInline[] }[] };

export interface TPlaced {
	span: TSpan;
	children?: TPlaced[];
}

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
			return { type: 'date', value: node.value };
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
	const attrs = (a: TMdAttrs | undefined): TEditAttrs | undefined =>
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

export interface TMdRow {
	span: TSpan;
	header?: boolean;
	cells: { span: TSpan; content: TMdInline[] }[];
}
