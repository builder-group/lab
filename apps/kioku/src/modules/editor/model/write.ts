import type { Node } from 'prosemirror-model';
import {
	blockToEdit,
	type TAlign,
	type TEditAttrs,
	type TEditBlock,
	type TEditDocument,
	type TEditInline,
	type TEditNode,
	type TEditRow,
	type TMdAttr,
	type TMdAttrs,
	type TMdBlock,
	type TSpan
} from '../markdown/ast';
import {
	attrsSig,
	givenAttrs,
	nameWritten,
	nativeOf,
	SHOW_KEY,
	type BlockRegistry
} from '../spec/registry';
import type { TBlockDefinition } from '../spec/types';
import { writeInlines } from './inline';
import { isChildLine, isMetadataColor } from './read';
import { blockAttrs, lineAttrs, spanAt } from './schema';

/**
 * The edit tree for a save: a block the person didn't touch is `{span}`, so its bytes are copied however deep it
 * sits; a changed block is written out naming its origin, with its untouched children and inline pieces kept. Which
 * nodes are untouched is `pristine`, the block and line nodes as last read or saved: ProseMirror keeps an unchanged
 * node the same object through every edit around it, and moving a block keeps it too.
 *
 * Alongside the tree comes its plan, the document positions of what was sent in the tree's shape, so the save's
 * answer can be applied to the document without parsing the new text, see `place.ts`.
 */
export function writeDocument(
	doc: Node,
	registry: BlockRegistry,
	text: TWriteText
): { edit: TEditDocument; plan: TPlan[] } {
	const blocks: TEditBlock[] = [];
	const plan: TPlan[] = [];
	doc.forEach((child, offset) => {
		const written = writeBlock(child, offset, registry, text);
		blocks.push(written.edit);
		plan.push(written.plan);
	});
	const edit: TEditDocument = { blocks };
	if (text.frontmatter != null) {
		edit.frontmatter = { span: text.frontmatter };
	}
	return { edit, plan };
}

/** The text a save writes over: its revision, its frontmatter, and which nodes still equal their bytes in it */
export interface TWriteText {
	rev: number;
	frontmatter: TSpan | null;
	isPristine: (node: Node) => boolean;
}

/** What a save sent for a block, by its position in the document it was made from */
export interface TPlan {
	pos: number;
	isKeep: boolean;
	line: TLinePlan | null;
	children: TPlan[];
	/** A table's rows, when it was written out */
	rows?: TRowPlan[];
}

/** A table row as sent: kept whole, or its cells each with whether its bytes stayed */
export interface TRowPlan {
	pos: number;
	isKeep: boolean;
	cells: { pos: number; isKept: boolean }[];
}

export interface TLinePlan {
	pos: number;
	/**
	 * Where its new span is: the block's own (a paragraph or heading), its first child's (a list item's or quote's
	 * paragraph), on its first line (a title), or nowhere when it wasn't sent, as an empty new line
	 */
	place: 'self' | 'child' | 'title' | 'none';
	/** Whether the line's bytes are as they were: kept whole, or every inline piece kept */
	isKept: boolean;
}

function writeBlock(
	node: Node,
	pos: number,
	registry: BlockRegistry,
	text: TWriteText
): { edit: TEditBlock; plan: TPlan } {
	const attrs = blockAttrs(node);
	const spec = registry.get(attrs.kind);
	const line = node.firstChild?.type.name === 'line' ? node.firstChild : null;
	const group = node.childCount > 1 ? node.child(1) : null;
	const groupPos = pos + 1 + (node.firstChild?.nodeSize ?? 0);
	const childPlans: TPlan[] = [];
	const children: TEditBlock[] = [];
	group?.forEach((child, offset) => {
		const written = writeBlock(child, groupPos + 1 + offset, registry, text);
		children.push(written.edit);
		childPlans.push(written.plan);
	});

	const span = spanAt(node, text.rev);
	// An empty line wrote nothing, so its empty span names no block to copy: it is written again, as nothing
	if (span != null && span[0] < span[1] && text.isPristine(node)) {
		const native = spec != null ? nativeOf(spec) : null;
		const place: TLinePlan['place'] = isChildLine(spec, attrs.lineFrom)
			? line != null && lineAttrs(line).span != null
				? 'child'
				: 'none'
			: native === 'paragraph' || native === 'heading'
				? 'self'
				: 'title';
		const keptTable = node.firstChild?.type.name === 'table' ? node.firstChild : null;
		return {
			edit: { span },
			plan: {
				pos,
				isKeep: true,
				line: line != null ? { pos: pos + 1, place, isKept: true } : null,
				children: childPlans,
				rows: keptTable != null ? keptRows(keptTable, pos + 1) : undefined
			}
		};
	}
	// A block turned into another Markdown form keeps nothing of its origin's form, whose bytes don't fit the new one:
	// its attributes, line and rows are written out. It still names the block it was read as, whose kind the crate
	// compares, so the blank lines around it stay as they were. An empty line's span is empty and names no block.
	const readSpec = attrs.read != null ? registry.get(attrs.read) : null;
	const isSameForm =
		attrs.read === attrs.kind ||
		(readSpec != null && spec != null && formKey(readSpec) === formKey(spec));
	const origin = isSameForm ? (span ?? undefined) : undefined;
	const named = span != null && span[0] < span[1] ? span : undefined;
	const table = node.firstChild?.type.name === 'table' ? node.firstChild : null;
	if (table != null) {
		// Rows are copied only from the table they were read in
		const written = writeTable(table, pos + 1, origin != null, text);
		return {
			edit: { ...written.edit, span: origin },
			plan: { pos, isKeep: false, line: null, children: [], rows: written.rows }
		};
	}
	if (spec == null || line == null) {
		const edit = spec == null ? sourceEdit(node) : leafEdit(node, spec, origin != null);
		// A table's source is written as raw lines, a node of another type than its origin
		const isRaw = edit.type === 'html' && spec != null && nativeOf(spec) === 'table';
		return {
			edit: { ...edit, span: isRaw ? undefined : named },
			plan: { pos, isKeep: false, line: null, children: [] }
		};
	}

	const lineSpan = isSameForm ? spanAt(line, text.rev) : null;
	const isLinePristine = lineSpan != null && text.isPristine(line);
	const inline = isLinePristine ? null : writeInlines(line, lineSpan);
	// A kept line that is a block of its own is sent as `{span}`; elsewhere it is its pieces
	const pieces = (): TEditInline[] => inline?.content ?? writeInlines(line, lineSpan).content;
	const linePlan = (place: TLinePlan['place']): TLinePlan => ({
		pos: pos + 1,
		place,
		isKept: inline?.isKept ?? true
	});
	const blockAttrsEdit = writeAttrs(spec, node, origin != null);

	const lineBlock = (attrsEdit: TEditAttrs | undefined): TEditBlock | null => {
		if (isLinePristine && lineSpan != null) {
			return { span: lineSpan };
		}
		if (lineSpan == null && line.content.size === 0) {
			return null;
		}
		return { type: 'paragraph', span: lineSpan ?? undefined, content: pieces(), attrs: attrsEdit };
	};
	const withLine = (
		attrsEdit: TEditAttrs | undefined
	): { children: TEditBlock[]; line: TLinePlan } => {
		const first = lineBlock(attrsEdit);
		return {
			children: first != null ? [first, ...children] : children,
			line: linePlan(first != null ? 'child' : 'none')
		};
	};

	const data = attrs.data;
	const native = nativeOf(spec);
	const form = spec.markdown;
	let edit: TEditNode;
	let plannedLine: TLinePlan;
	if (native === 'paragraph') {
		edit = { type: 'paragraph', content: pieces(), attrs: blockAttrsEdit };
		plannedLine = linePlan('self');
	} else if (native === 'heading') {
		const level = Number(data['level'] ?? 1);
		edit = {
			type: 'heading',
			level,
			setext: attrs.form['setext'] === true && level <= 2 ? true : undefined,
			content: pieces(),
			attrs: blockAttrsEdit
		};
		plannedLine = linePlan('self');
	} else if ('native' in form && form.native === 'item') {
		// An item's and a quote's attributes are their own; the crate writes them at the end of the first paragraph
		const parts = withLine(undefined);
		edit = {
			type: 'item',
			list: form.list === 'ordered' ? 'ordered' : 'bullet',
			number:
				form.list === 'ordered' && typeof data['number'] === 'number' ? data['number'] : undefined,
			task: form.list === 'todo' ? data['checked'] === true : undefined,
			attrs: blockAttrsEdit,
			children: parts.children
		};
		plannedLine = parts.line;
	} else if (native === 'quote') {
		const parts = withLine(undefined);
		edit = { type: 'quote', attrs: blockAttrsEdit, children: parts.children };
		plannedLine = parts.line;
	} else if (native === 'callout') {
		// An empty line before blocks is an empty title, which the crate writes as a blank line after the first, so
		// the first block isn't read back as the line (the body spec's callouts)
		const isLineEmpty = line.content.size === 0 && children.length > 0;
		const isTitle = attrs.lineFrom === 'title' || isLineEmpty;
		const lineAttrsEdit = attrs.form['lineAttrs'] as TMdAttrs | undefined;
		const parts = isTitle
			? { children, line: linePlan('title') }
			: withLine(lineAttrsEdit != null ? { entries: lineAttrsEdit.entries } : undefined);
		const metadata = attrs.form['metadata'] as string | undefined;
		// A color written as `[!note|red]` stays there, also once it changes
		const isColorForm = metadata != null && isMetadataColor(metadata);
		const background = typeof data['background'] === 'string' ? data['background'] : undefined;
		edit = {
			type: 'callout',
			kind: String(data['kind'] ?? 'note'),
			metadata: isColorForm ? (background !== 'default' ? background : undefined) : metadata,
			fold: attrs.form['fold'] as string | undefined,
			title: isLineEmpty ? [] : isTitle && line.content.size > 0 ? pieces() : undefined,
			attrs: isColorForm ? withoutEntry(blockAttrsEdit, 'background') : blockAttrsEdit,
			children: parts.children
		};
		plannedLine = parts.line;
	} else {
		edit = {
			type: 'container',
			name: nameWritten(spec, attrs.form) ?? spec.id,
			title: line.content.size > 0 ? pieces() : undefined,
			attrs: blockAttrsEdit,
			closed: attrs.form['closed'] === false ? false : undefined,
			children
		};
		plannedLine = linePlan('title');
	}
	return {
		edit: { ...edit, span: named },
		plan: { pos, isKeep: false, line: plannedLine, children: childPlans }
	};
}

/**
 * A table's edit: every row still as read or saved is `{span}`, so its bytes are copied; a changed row is its cells,
 * each naming the cell it was read as, with its untouched inline pieces kept
 */
function writeTable(
	table: Node,
	pos: number,
	hasOrigin: boolean,
	text: TWriteText
): { edit: TEditNode; rows: TRowPlan[] } {
	const rows: TEditRow[] = [];
	const plans: TRowPlan[] = [];
	table.forEach((row, rowOffset) => {
		const rowPos = pos + 1 + rowOffset;
		const rowSpan = hasOrigin ? spanAt(row, text.rev) : null;
		if (rowSpan != null && text.isPristine(row)) {
			rows.push({ span: rowSpan });
			const cells: TRowPlan['cells'] = [];
			row.forEach((_cell, cellOffset) =>
				cells.push({ pos: rowPos + 1 + cellOffset, isKept: true })
			);
			plans.push({ pos: rowPos, isKeep: true, cells });
			return;
		}
		const cells: { span?: TSpan; content: TEditInline[] }[] = [];
		const cellPlans: TRowPlan['cells'] = [];
		row.forEach((cell, cellOffset) => {
			const cellSpan = rowSpan != null ? spanAt(cell, text.rev) : null;
			const isCellPristine = cellSpan != null && text.isPristine(cell);
			const inline = writeInlines(cell, cellSpan);
			cells.push({ span: cellSpan ?? undefined, content: inline.content });
			cellPlans.push({ pos: rowPos + 1 + cellOffset, isKept: isCellPristine || inline.isKept });
		});
		rows.push({ span: rowSpan ?? undefined, cells });
		plans.push({ pos: rowPos, isKeep: false, cells: cellPlans });
	});
	return { edit: { type: 'table', align: table.attrs['align'] as TAlign[], rows }, rows: plans };
}

/** The plan of a table copied whole: every row and cell kept */
function keptRows(table: Node, pos: number): TRowPlan[] {
	const rows: TRowPlan[] = [];
	table.forEach((row, rowOffset) => {
		const rowPos = pos + 1 + rowOffset;
		const cells: TRowPlan['cells'] = [];
		row.forEach((_cell, cellOffset) => cells.push({ pos: rowPos + 1 + cellOffset, isKept: true }));
		rows.push({ pos: rowPos, isKeep: true, cells });
	});
	return rows;
}

/** A block without a line: code, math, a table's source, a fence's settings, an image or a divider */
function leafEdit(node: Node, spec: TBlockDefinition, isCurrent: boolean): TEditNode {
	const attrs = blockAttrs(node);
	const body = node.firstChild?.textContent ?? '';
	const lines = body !== '' ? `${body}\n` : '';
	const form = spec.markdown;
	if ('code' in form) {
		const info = String(attrs.data['info'] ?? '');
		// No entries take out those the info string holds
		const entries = writeAttrs(spec, node, isCurrent) ?? { entries: [] };
		return { type: 'code', info: info || undefined, attrs: entries, text: lines };
	}
	if ('fence' in form) {
		return {
			type: 'fenced_block',
			name: nameWritten(spec, attrs.form) ?? form.fence,
			attrs: writeAttrs(spec, node, isCurrent),
			text: String(node.firstChild?.attrs['text'] ?? '')
		};
	}
	if ('native' in form && form.native === 'math') {
		return { type: 'math', text: lines };
	}
	if ('native' in form && form.native === 'table') {
		// A table the cell editor can't hold is edited as its source, written as typed
		return { type: 'html', text: body };
	}
	if ('native' in form && form.native === 'image') {
		const alt = String(attrs.data['alt'] ?? '');
		const title = String(attrs.data['title'] ?? '');
		return {
			type: 'paragraph',
			content: [
				{
					type: 'image',
					url: String(attrs.data['src'] ?? ''),
					title: title !== '' ? title : undefined,
					children: alt !== '' ? [{ type: 'text', text: alt }] : []
				}
			],
			// Its width and other `{…}`, after the image
			attrs: writeAttrs(spec, node, isCurrent)
		};
	}
	if ('native' in form && form.native === 'file') {
		const name = String(attrs.data['name'] ?? '');
		const title = String(attrs.data['title'] ?? '');
		return {
			type: 'paragraph',
			content: [
				{
					type: 'link',
					url: String(attrs.data['src'] ?? ''),
					title: title !== '' ? title : undefined,
					children: name !== '' ? [{ type: 'text', text: name }] : []
				}
			],
			attrs: writeAttrs(spec, node, isCurrent)
		};
	}
	if ('native' in form && form.native === 'link') {
		const src = String(attrs.data['src'] ?? '');
		const name = String(attrs.data['name'] ?? '');
		const title = String(attrs.data['title'] ?? '');
		const text = name !== '' ? name : src;
		return {
			type: 'paragraph',
			content: [
				{
					type: 'link',
					url: src,
					title: title !== '' ? title : undefined,
					// Without a name or a description, the bare address
					autolink: name === '' && title === '' && src !== '',
					children: text !== '' ? [{ type: 'text', text }] : []
				}
			],
			attrs: writeAttrs(spec, node, isCurrent)
		};
	}
	if ('native' in form && form.native === 'embed') {
		const block = String(attrs.data['block'] ?? '');
		return {
			type: 'paragraph',
			content: [
				{
					type: 'wiki_link',
					target: String(attrs.data['target'] ?? ''),
					heading: block !== '' ? `^${block}` : null,
					embed: true,
					children: []
				}
			]
		};
	}
	if ('native' in form && form.native === 'rule') {
		return { type: 'rule' };
	}
	// A form with a line, such as a directive, that lost its line: writing anything in its place would lose data.
	// `checkBlock` refuses specs that would make one.
	throw new Error(
		`Block "${spec.id}" has no line, and its Markdown form can't be written without one`
	);
}

function sourceEdit(node: Node): TEditNode {
	const md = blockAttrs(node).md as TMdBlock | null;
	return md != null ? blockToEdit(md) : { type: 'rule' };
}

/** The block's `{…}`: kept as written when the attributes they give are unchanged, else in Kioku's order */
function writeAttrs(
	spec: TBlockDefinition,
	node: Node,
	isCurrent: boolean
): TEditAttrs | undefined {
	const attrs = blockAttrs(node);
	const origin = isCurrent ? attrs.attrsOrigin : null;
	if (origin != null && origin.sig === attrsSig(spec, attrs.data, attrs.extra)) {
		return { span: origin.span, entries: origin.entries as TMdAttr[] };
	}
	const form = spec.markdown;
	const shown =
		'native' in form && form.native === 'link' ? [{ key: SHOW_KEY, value: form.show }] : [];
	const entries: TMdAttr[] = [
		...shown,
		...Object.entries(givenAttrs(spec, attrs.data)).map(([key, value]) => ({
			key,
			value: String(value)
		})),
		...(attrs.extra as TMdAttr[])
	];
	return entries.length > 0 ? { entries } : undefined;
}

/** `{…}` without `key`, as new entries; those read back unchanged keep their place */
function withoutEntry(attrs: TEditAttrs | undefined, key: string): TEditAttrs | undefined {
	if (attrs == null || !attrs.entries.some((entry) => 'key' in entry && entry.key === key)) {
		return attrs;
	}
	const entries = attrs.entries.filter((entry) => !('key' in entry && entry.key === key));
	return entries.length > 0 ? { entries } : undefined;
}

/**
 * Which Markdown form a spec writes, so blocks of two kinds in one form keep their origins, such as a to-do turned
 * bullet
 */
function formKey(spec: TBlockDefinition): string {
	const form = spec.markdown;
	return 'native' in form ? form.native : JSON.stringify(form);
}
