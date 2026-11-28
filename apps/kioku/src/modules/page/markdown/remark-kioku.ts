import type { Blockquote, Html, Node, Paragraph, PhrasingContent, Root, RootContent } from 'mdast';

/*
 * Kioku's blocks beyond CommonMark, as remark transforms on the tree remark-parse makes. The editor and the
 * block splitter that keeps unedited text both use them, so they agree on what one block is.
 *
 *   > [!note] Title           callout, a blockquote whose first line names its kind
 *   <details><summary>…       toggle, from the opening tag to its </details> at the same level
 *   ```kioku-view             embedded database view
 *   [[Page]]                  wikilink inside text
 */

export interface TCalloutNode extends Node {
	type: 'callout';
	/** The kind as written, such as `note` or `WARNING` */
	kind: string;
	/** Obsidian's fold marker after the kind, `+` or `-`, kept as written */
	fold: string;
	/** Whether the first line had a title, which is then the first child paragraph */
	titled: boolean;
	children: RootContent[];
}

export interface TDetailsNode extends Node {
	type: 'details';
	summary: string;
	open: boolean;
	children: RootContent[];
}

export interface TKiokuViewNode extends Node {
	type: 'kiokuView';
	value: string;
}

export interface TWikiLinkNode extends Node {
	type: 'wikiLink';
	/** The link as written between the brackets, such as `Page`, `Folder/Page#Heading` or `Page|label` */
	value: string;
}

export const KIOKU_VIEW_LANGUAGE = 'kioku-view';

/** The emoji a callout of each kind shows, like Notion's callout icon */
export const CALLOUT_ICONS: Record<string, string> = {
	note: '💡',
	info: 'ℹ️',
	tip: '✅',
	important: '❗️',
	warning: '⚠️',
	caution: '🛑',
	danger: '🛑'
};

const CALLOUT_MARKER = /^\[!([A-Za-z][\w-]*)\]([+-]?)[ \t]*/;
const DETAILS_OPEN = /^<details(\s[^>]*)?>\s*(?:<summary>([\s\S]*?)<\/summary>)?\s*$/i;
const DETAILS_CLOSE = /^<\/details>\s*$/i;
const WIKILINK = /\[\[([^[\]\n]+?)\]\]/g;

interface TParent extends Node {
	children: Node[];
}

/** Groups `<details>` … `</details>` into one node, in every container */
export function remarkDetails() {
	return (tree: Root): void => {
		visitParents(tree, groupDetails);
	};
}

/** Turns `> [!kind] Title` blockquotes into callouts and ` ```kioku-view ` fences into embedded views */
export function remarkKiokuBlocks() {
	return (tree: Root): void => {
		visitParents(tree, (parent) => {
			parent.children = parent.children.map((child) => {
				if (child.type === 'blockquote') {
					return toCallout(child as Blockquote) ?? child;
				}
				if (
					child.type === 'code' &&
					(child as { lang?: string | null }).lang === KIOKU_VIEW_LANGUAGE
				) {
					const view: TKiokuViewNode = {
						type: 'kiokuView',
						value: (child as unknown as { value: string }).value,
						position: child.position
					};
					return view;
				}
				return child;
			});
		});
	};
}

/** Splits text on `[[…]]` into wikilink nodes */
export function remarkWikiLinks() {
	return (tree: Root): void => {
		visitParents(tree, (parent) => {
			if (!parent.children.some((c) => c.type === 'text')) {
				return;
			}
			parent.children = parent.children.flatMap((child) =>
				child.type === 'text'
					? splitWikiLinks((child as unknown as { value: string }).value)
					: [child]
			);
		});
	};
}

export function parseDetailsOpen(value: string): { summary: string; open: boolean } | null {
	const match = DETAILS_OPEN.exec(value.trim());
	if (match == null) {
		return null;
	}
	return {
		summary: decodeEntities(match[2]?.trim() ?? ''),
		open: /\bopen\b/i.test(match[1] ?? '')
	};
}

export function detailsOpenHtml(summary: string, open: boolean): string {
	return `<details${open ? ' open' : ''}><summary>${encodeEntities(summary)}</summary>`;
}

function splitWikiLinks(value: string): Node[] {
	const nodes: Node[] = [];
	let last = 0;
	for (const match of value.matchAll(WIKILINK)) {
		const start = match.index;
		if (start > last) {
			nodes.push({ type: 'text', value: value.slice(last, start) } as Node);
		}
		const link: TWikiLinkNode = { type: 'wikiLink', value: match[1] ?? '' };
		nodes.push(link);
		last = start + match[0].length;
	}
	if (!nodes.length) {
		return [{ type: 'text', value } as Node];
	}
	if (last < value.length) {
		nodes.push({ type: 'text', value: value.slice(last) } as Node);
	}
	return nodes;
}

function groupDetails(parent: TParent): void {
	const children = parent.children;
	const next: Node[] = [];
	for (let i = 0; i < children.length; i++) {
		const child = children[i] as Node;
		const open = child.type === 'html' ? parseDetailsOpen((child as Html).value) : null;
		const end = open == null ? -1 : findClose(children, i + 1);
		if (open == null || end < 0) {
			next.push(child);
			continue;
		}
		const inner = children.slice(i + 1, end) as RootContent[];
		const close = children[end] as Node;
		const details: TDetailsNode = {
			type: 'details',
			summary: open.summary,
			open: open.open,
			children: inner,
			position:
				child.position != null && close.position != null
					? { start: child.position.start, end: close.position.end }
					: undefined
		};
		groupDetails(details as unknown as TParent);
		next.push(details);
		i = end;
	}
	parent.children = next;
}

/** Index of the `</details>` closing the one opened before `from`, counting nested toggles */
function findClose(children: Node[], from: number): number {
	let depth = 0;
	for (let i = from; i < children.length; i++) {
		const child = children[i] as Node;
		if (child.type !== 'html') {
			continue;
		}
		const value = (child as Html).value;
		if (parseDetailsOpen(value) != null) {
			depth++;
		} else if (DETAILS_CLOSE.test(value.trim())) {
			if (depth === 0) {
				return i;
			}
			depth--;
		}
	}
	return -1;
}

function toCallout(quote: Blockquote): TCalloutNode | null {
	const [first, ...rest] = quote.children;
	if (first?.type !== 'paragraph') {
		return null;
	}
	const [head, ...inline] = first.children;
	const marker = head?.type === 'text' ? CALLOUT_MARKER.exec(head.value) : null;
	if (head?.type !== 'text' || marker == null) {
		return null;
	}
	// The first line after the marker is the title, the lines after it start the body
	const afterMarker: PhrasingContent[] = [
		{ type: 'text', value: head.value.slice(marker[0].length) },
		...inline
	];
	const title: PhrasingContent[] = [];
	let body: PhrasingContent[] = [];
	for (let i = 0; i < afterMarker.length; i++) {
		const node = afterMarker[i] as PhrasingContent;
		const newline = node.type === 'text' ? node.value.indexOf('\n') : -1;
		if (node.type === 'text' && newline >= 0) {
			title.push({ type: 'text', value: node.value.slice(0, newline) });
			body = [{ type: 'text', value: node.value.slice(newline + 1) }, ...afterMarker.slice(i + 1)];
			break;
		}
		if (node.type === 'break') {
			body = afterMarker.slice(i + 1);
			break;
		}
		title.push(node);
	}
	const isEmpty = (nodes: PhrasingContent[]): boolean =>
		nodes.every((n) => n.type === 'text' && n.value.trim() === '');
	const paragraphs: Paragraph[] = [];
	const titled = !isEmpty(title);
	if (titled) {
		paragraphs.push({ type: 'paragraph', children: trimText(title) });
	}
	if (!isEmpty(body)) {
		paragraphs.push({ type: 'paragraph', children: trimText(body) });
	}
	return {
		type: 'callout',
		kind: marker[1] ?? 'note',
		fold: marker[2] ?? '',
		titled,
		children: [...paragraphs, ...rest],
		position: quote.position
	};
}

function trimText(nodes: PhrasingContent[]): PhrasingContent[] {
	const copy = [...nodes];
	const first = copy[0];
	if (first?.type === 'text') {
		copy[0] = { ...first, value: first.value.replace(/^[ \t]+/, '') };
	}
	const last = copy[copy.length - 1];
	if (last?.type === 'text') {
		copy[copy.length - 1] = { ...last, value: last.value.replace(/[ \t]+$/, '') };
	}
	return copy.filter((n) => n.type !== 'text' || n.value !== '');
}

function visitParents(node: Node, visit: (parent: TParent) => void): void {
	const children = (node as Partial<TParent>).children;
	if (!Array.isArray(children)) {
		return;
	}
	visit(node as TParent);
	for (const child of (node as TParent).children) {
		visitParents(child, visit);
	}
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"' };

function decodeEntities(text: string): string {
	return text.replace(/&(?:amp|lt|gt|quot);/g, (entity) => ENTITIES[entity] ?? entity);
}

function encodeEntities(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
