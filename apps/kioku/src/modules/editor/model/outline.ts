import type { Node } from 'prosemirror-model';
import type { BlockRegistry } from '../spec/registry';
import { blockAttrs } from './schema';

/** A heading of the page, for its Contents */
export interface THeadingEntry {
	/** 1 for `#`, deeper levels as written */
	level: number;
	text: string;
	/** The heading block's position in the document */
	pos: number;
}

/**
 * The page's headings in page order: the blocks whose spec has the `heading` trait, such as headings and toggle
 * headings, also those nested in toggles, callouts and columns, as the index reads them for `[[Page#Heading]]`
 */
export function pageOutline(doc: Node, registry: BlockRegistry): THeadingEntry[] {
	const headings: THeadingEntry[] = [];
	doc.descendants((node, pos) => {
		if (node.type.name !== 'block') {
			// Groups hold blocks; lines, code and atoms hold no headings
			return node.type.name === 'group';
		}
		const level = headingLevel(node, registry);
		if (level != null) {
			headings.push({ level, text: node.firstChild?.textContent ?? '', pos });
		}
		return true;
	});
	return headings;
}

/** How many words the page's text has: runs of letters and digits, with `'` or `-` inside a word joining it */
export function wordCount(doc: Node): number {
	const text = doc.textBetween(0, doc.content.size, ' ', ' ');
	return text.match(WORD)?.length ?? 0;
}

const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/** The outline level of a block with the `heading` trait: its attribute's number, else the attribute's default */
function headingLevel(node: Node, registry: BlockRegistry): number | null {
	const { kind, data } = blockAttrs(node);
	const spec = registry.get(kind);
	const key = spec?.traits?.heading;
	if (spec == null || key == null) {
		return null;
	}
	const level = data[key] ?? spec.attrs?.[key]?.default;
	return typeof level === 'number' ? level : null;
}
