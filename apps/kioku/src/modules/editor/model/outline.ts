import type { Node } from 'prosemirror-model';
import type { BlockRegistry } from '../spec/registry';
import type { TOutlineHeading } from '../spec/types';
import { blockAttrs } from './schema';

/**
 * The page's headings in page order: the blocks whose spec has the `heading` trait, such as headings and toggle
 * headings, also those nested in toggles, callouts and columns, as the index reads them for `[[Page#Heading]]`.
 *
 * A key changes only the block it is typed in, and ProseMirror keeps every other top-level block the same node, so the
 * outline reads again only the top-level blocks a change touched, and keeps its list, the same array, while no
 * heading's level, text or order changed. Typing in a paragraph of a long page costs it a lookup per top-level block.
 */
export class PageOutline {
	// The headings of a top-level block, with their positions from the block's start, by the block's node
	private readonly byBlock = new WeakMap<Node, TBlockHeadings>();
	private doc: Node | null = null;
	private headings: readonly TOutlineHeading[] = [];
	private positions: readonly number[] = [];

	constructor(private readonly registry: BlockRegistry) {}

	/** The headings of `doc`: the same array as last time while no heading's level, text or order changed */
	read(doc: Node): readonly TOutlineHeading[] {
		this.update(doc);
		return this.headings;
	}

	/** Where each heading of `read(doc)` starts in `doc`, by the heading's index */
	positionsIn(doc: Node): readonly number[] {
		this.update(doc);
		return this.positions;
	}

	private update(doc: Node): void {
		if (doc === this.doc) {
			return;
		}
		const headings: TOutlineHeading[] = [];
		const positions: number[] = [];
		doc.forEach((block, offset) => {
			const inBlock = this.headingsOf(block);
			for (let i = 0; i < inBlock.headings.length; i++) {
				headings.push(inBlock.headings[i] as TOutlineHeading);
				positions.push(offset + (inBlock.offsets[i] as number));
			}
		});
		this.doc = doc;
		this.positions = positions;
		if (!isSameOutline(this.headings, headings)) {
			this.headings = headings;
		}
	}

	private headingsOf(block: Node): TBlockHeadings {
		const known = this.byBlock.get(block);
		if (known != null) {
			return known;
		}
		const found: TBlockHeadings = { headings: [], offsets: [] };
		const visit = (node: Node, offset: number): boolean => {
			if (node.type.name !== 'block') {
				// Groups hold blocks; lines, code and atoms hold no headings
				return node.type.name === 'group';
			}
			const level = headingLevel(node, this.registry);
			if (level != null) {
				found.headings.push({ level, text: node.firstChild?.textContent ?? '' });
				found.offsets.push(offset);
			}
			return true;
		};
		if (visit(block, 0)) {
			// `descendants` counts from the block's content, one past its start
			block.descendants((node, pos) => visit(node, pos + 1));
		}
		this.byBlock.set(block, found);
		return found;
	}
}

interface TBlockHeadings {
	headings: TOutlineHeading[];
	offsets: number[];
}

/**
 * A key per heading for a list that shows them: its level and text, and how many like it come before, so a heading
 * added, removed or renamed changes its own key alone and a list redraws only its row
 */
export function headingKeys(headings: readonly TOutlineHeading[]): string[] {
	const seen = new Map<string, number>();
	return headings.map((heading) => {
		const key = `${String(heading.level)} ${heading.text}`;
		const nth = seen.get(key) ?? 0;
		seen.set(key, nth + 1);
		return `${key} ${String(nth)}`;
	});
}

function isSameOutline(a: readonly TOutlineHeading[], b: readonly TOutlineHeading[]): boolean {
	return (
		a.length === b.length && a.every((h, i) => h.level === b[i]?.level && h.text === b[i]?.text)
	);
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
