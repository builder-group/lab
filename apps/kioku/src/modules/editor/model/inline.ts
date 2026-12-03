import type { Mark, Node } from 'prosemirror-model';
import {
	inlineToEdit,
	type TEditInline,
	type TEditInlineNode,
	type TMdAttr,
	type TMdInline,
	type TSpan
} from '../markdown/ast';
import { markType, nodeType, schema } from './schema';

/*
 * A line's inline content, between the Markdown tree and the editor.
 *
 * Each top-level inline node of a line becomes text with marks, carrying an `origin` mark: where the node was in the
 * line, relative to the line's start, and its signature, the written form of what it read as. Saving writes a piece
 * whose content still has its signature as `{span}`, so its bytes are copied; a changed piece is written out, naming
 * its origin. The mark also holds the line's `key`: text moved to another line, by a split, join or paste, carries
 * the key of the line it came from and counts as new there.
 */

// Marks that nest other content, outermost first, as the schema ranks them
const WRAPS = ['color', 'link', 'strong', 'em', 'strike', 'underline', 'highlight'] as const;

/** A line's content from the tree, with origin marks relative to `lineStart` */
export function readInlines(nodes: readonly TMdInline[], lineStart: number, key: number): Node[] {
	const out: Node[] = [];
	for (const node of nodes) {
		let pieces = inlineNodes(node, []);
		if (!pieces.length) {
			pieces = [atomOf(node, [])];
		}
		const origin = markType('origin').create({
			key,
			at: node.span[0] - lineStart,
			len: node.span[1] - node.span[0],
			sig: JSON.stringify(editInlines(pieces)),
			md: node
		});
		out.push(...pieces.map((piece) => piece.mark(origin.addToSet(piece.marks))));
	}
	return out;
}

function inlineNodes(node: TMdInline, marks: readonly Mark[]): Node[] {
	const with_ = (mark: Mark): readonly Mark[] => mark.addToSet(marks);
	const children = (nodes: readonly TMdInline[], next: readonly Mark[]): Node[] =>
		nodes.flatMap((child) => inlineNodes(child, next));
	switch (node.type) {
		case 'text':
			return node.text !== '' ? [schema.text(node.text, marks)] : [];
		case 'code':
			return node.text !== '' ? [schema.text(node.text, with_(markType('code').create()))] : [];
		case 'soft_break':
			return [nodeType('soft_break').create(null, null, marks)];
		case 'line_break':
			return [nodeType('hard_break').create(null, null, marks)];
		case 'emph':
			return children(node.children, with_(markType('em').create()));
		case 'strong':
		case 'strike':
		case 'underline':
		case 'highlight':
			return children(node.children, with_(markType(node.type).create()));
		case 'link':
			return children(
				node.children,
				with_(
					markType('link').create({
						url: node.url,
						title: node.title ?? '',
						autolink: node.autolink ?? false
					})
				)
			);
		case 'span':
			return children(
				node.children,
				with_(markType('color').create(colorAttrs(node.attrs.entries)))
			);
		case 'wiki_link':
			return node.embed === true
				? [atomOf(node, marks)]
				: [
						nodeType('wiki_link').create(
							{
								target: node.target,
								heading: node.heading ?? null,
								label: node.children.length > 0 ? node.children.map(labelOf).join('') : null,
								md: node
							},
							null,
							marks
						)
					];
		case 'date':
			return [
				nodeType('date').create(
					{ start: node.start ?? null, end: node.end ?? null, md: node },
					null,
					marks
				)
			];
		case 'math':
			return [nodeType('math_inline').create({ text: node.text, md: node }, null, marks)];
		default:
			return [atomOf(node, marks)];
	}
}

/** A span's `{…}` as the color mark's attributes: its color and background, and its other entries as written */
function colorAttrs(entries: readonly TMdAttr[]): {
	color: string | null;
	background: string | null;
	extra: TMdAttr[];
} {
	const pick = (key: string): string | null => {
		const entry = entries.find((e) => 'key' in e && e.key === key);
		return entry?.value ?? null;
	};
	return {
		color: pick('color'),
		background: pick('background'),
		extra: entries.filter((e) => !('key' in e && (e.key === 'color' || e.key === 'background')))
	};
}

function atomOf(node: TMdInline, marks: readonly Mark[]): Node {
	return nodeType('inline_atom').create({ md: node, label: labelOf(node) }, null, marks);
}

/** The text of inline nodes as they show, such as a page link's label */
export function labelText(nodes: readonly TMdInline[]): string {
	return nodes.map(labelOf).join('');
}

/** What an inline node the kernel doesn't edit yet shows */
function labelOf(node: TMdInline): string {
	switch (node.type) {
		case 'wiki_link':
			return node.children.length > 0 ? node.children.map(labelOf).join('') : node.target;
		case 'date':
			return `@${node.value}`;
		case 'math':
			return node.text;
		case 'text':
		case 'code':
			return node.text;
		case 'html':
		case 'comment':
		case 'footnote':
			return node.text;
		case 'soft_break':
		case 'line_break':
			return ' ';
		default:
			return 'children' in node ? node.children.map(labelOf).join('') : '';
	}
}

/** Inline content as the edit tree writes it, nested by its marks, without origins, as a page's title is sent too */
export function editInlines(nodes: readonly Node[]): TEditInlineNode[] {
	const out: TEditInlineNode[] = [];
	let i = 0;
	for (let node = nodes[0]; node != null; node = nodes[i]) {
		const wrap = node.marks.find((mark) => (WRAPS as readonly string[]).includes(mark.type.name));
		if (wrap == null) {
			out.push(leafOf(node));
			i++;
			continue;
		}
		let j = i + 1;
		while (j < nodes.length && wrap.isInSet(nodes[j]?.marks ?? [])) {
			j++;
		}
		const inner = nodes.slice(i, j).map((n) => n.mark(wrap.removeFromSet(n.marks)));
		out.push(wrapOf(wrap, editInlines(inner)));
		i = j;
	}
	return mergeText(out);
}

function leafOf(node: Node): TEditInlineNode {
	if (node.isText) {
		const text = node.text ?? '';
		return node.marks.some((mark) => mark.type.name === 'code')
			? { type: 'code', text }
			: { type: 'text', text };
	}
	const md = node.attrs['md'] as TMdInline | null;
	switch (node.type.name) {
		case 'hard_break':
			return { type: 'line_break' };
		case 'soft_break':
			return { type: 'soft_break' };
		case 'wiki_link': {
			const target = node.attrs['target'] as string;
			const heading = (node.attrs['heading'] as string | null) ?? undefined;
			const label = node.attrs['label'] as string | null;
			if (md?.type === 'wiki_link' && md.target === target && md.heading === heading) {
				const read = md.children.length > 0 ? md.children.map(labelOf).join('') : null;
				if (read === label) {
					return inlineToEdit(md);
				}
			}
			return {
				type: 'wiki_link',
				target,
				heading,
				children: label != null ? [{ type: 'text', text: label }] : []
			};
		}
		case 'date': {
			const start = node.attrs['start'] as string | null;
			const end = node.attrs['end'] as string | null;
			return md?.type === 'date' && (md.start ?? null) === start && (md.end ?? null) === end
				? inlineToEdit(md)
				: { type: 'date', start, end };
		}
		case 'math_inline': {
			const text = node.attrs['text'] as string;
			return md?.type === 'math' && md.text === text
				? inlineToEdit(md)
				: { type: 'math', text, display: md?.type === 'math' ? md.display : undefined };
		}
		default:
			return inlineToEdit(md as TMdInline);
	}
}

function wrapOf(mark: Mark, children: TEditInline[]): TEditInlineNode {
	switch (mark.type.name) {
		case 'link':
			return {
				type: 'link',
				url: mark.attrs['url'] as string,
				title: (mark.attrs['title'] as string) || undefined,
				autolink: (mark.attrs['autolink'] as boolean) || undefined,
				children
			};
		case 'em':
			return { type: 'emph', children };
		case 'color': {
			const color = mark.attrs['color'] as string | null;
			const background = mark.attrs['background'] as string | null;
			const entries: TMdAttr[] = [
				...(color != null ? [{ key: 'color', value: color }] : []),
				...(background != null ? [{ key: 'background', value: background }] : []),
				...(mark.attrs['extra'] as TMdAttr[])
			];
			return { type: 'span', attrs: { entries }, children };
		}
		default:
			return { type: mark.type.name as 'strong' | 'strike' | 'underline' | 'highlight', children };
	}
}

function mergeText(nodes: TEditInlineNode[]): TEditInlineNode[] {
	const out: TEditInlineNode[] = [];
	for (const node of nodes) {
		const last = out.at(-1);
		if (
			last != null &&
			(last.type === 'text' || last.type === 'code') &&
			last.type === node.type &&
			'text' in node
		) {
			out[out.length - 1] = { ...last, text: last.text + node.text };
		} else {
			out.push(node);
		}
	}
	return out;
}

/**
 * A line's content for the edit tree: pieces whose content is still what they read as are kept by their span, the
 * rest written out. `isKept` says every piece was kept, so the line's bytes didn't change.
 */
export function writeInlines(
	line: Node,
	lineSpan: TSpan | null
): { content: TEditInline[]; isKept: boolean } {
	const key = line.attrs['key'] as number;
	const content: TEditInline[] = [];
	let isKept = true;
	for (const { origin, nodes } of pieces(line, key, lineSpan)) {
		const written = editInlines(nodes);
		if (origin != null && lineSpan != null) {
			const at = origin.attrs['at'] as number;
			const span: TSpan = [lineSpan[0] + at, lineSpan[0] + at + (origin.attrs['len'] as number)];
			if (JSON.stringify(written) === origin.attrs['sig']) {
				content.push({ span });
			} else {
				isKept = false;
				const md = origin.attrs['md'] as TMdInline;
				content.push(
					...(written.length === 1 && written[0] != null
						? [withOrigins(written[0], md, span[0] - md.span[0])]
						: written)
				);
			}
		} else {
			isKept = false;
			content.push(...written);
		}
	}
	return { content, isKept };
}

/**
 * The line's content in runs of one origin. New text that shares a mark with the piece beside it, such as a word
 * typed at the end of `_lines_`, joins that piece, so it is written as one emphasis rather than two.
 */
function pieces(
	line: Node,
	key: number,
	lineSpan: TSpan | null
): { origin: Mark | null; nodes: Node[] }[] {
	const runs: { origin: Mark | null; nodes: Node[] }[] = [];
	line.forEach((node) => {
		const origin = originOf(node, key, lineSpan);
		const last = runs.at(-1);
		if (last != null && sameMark(last.origin, origin)) {
			last.nodes.push(node);
		} else {
			runs.push({ origin, nodes: [node] });
		}
	});
	const joined: typeof runs = [];
	for (const run of runs) {
		const last = joined.at(-1);
		const isNew = run.origin == null || last?.origin == null;
		const before = last?.nodes.at(-1);
		const after = run.nodes[0];
		if (last != null && isNew && before != null && after != null && sharesWrap(before, after)) {
			last.nodes.push(...run.nodes);
			last.origin ??= run.origin;
		} else {
			joined.push({ ...run, nodes: [...run.nodes] });
		}
	}
	return joined;
}

/**
 * A changed piece naming its origin, and its children theirs where they still stand in the same place as the same
 * kind, so the serializer keeps their delimiters, such as `_` for emphasis. `shift` moves the origin's spans, read
 * from an older text, to the text now.
 */
function withOrigins(node: TEditInlineNode, origin: TMdInline, shift: number): TEditInlineNode {
	if (node.type !== origin.type) {
		return node;
	}
	const span: TSpan = [origin.span[0] + shift, origin.span[1] + shift];
	const below = origin.children;
	if (node.children == null || below == null) {
		return { ...node, span };
	}
	const children = node.children.map((child, index) => {
		const before = below[index];
		return before != null && 'type' in child ? withOrigins(child, before, shift) : child;
	});
	return { ...node, span, children } as TEditInlineNode;
}

function sharesWrap(a: Node, b: Node): boolean {
	return a.marks.some(
		(mark) => (WRAPS as readonly string[]).includes(mark.type.name) && mark.isInSet(b.marks)
	);
}

function sameMark(a: Mark | null, b: Mark | null): boolean {
	return a === b || (a != null && b != null && a.eq(b));
}

function originOf(node: Node, key: number, lineSpan: TSpan | null): Mark | null {
	if (lineSpan == null) {
		return null;
	}
	const mark = node.marks.find((m) => m.type.name === 'origin');
	return mark != null && mark.attrs['key'] === key ? mark : null;
}
