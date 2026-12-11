import type { Node } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import type { Mapping } from 'prosemirror-transform';
import type { TEditDocument, TMdBlock, TMdDocument, TMdOutput, TSpan } from '../markdown/ast';
import type { BlockRegistry } from '../spec/registry';
import { spanText } from './bytes';
import { placeOutput } from './place';
import { readBlock, readDocument } from './read';
import { isTextLine, nodesByPos, spanAt, SPANNED } from './schema';
import { writeDocument, type TPlan } from './write';

/**
 * A page's text as the editor last read or wrote it, and which nodes of the document still equal their bytes in
 * it. Reading makes the document; a save turns the document into the edit tree and, with the answer, moves the text
 * on and records the nodes that now equal it again.
 *
 * Each text has a revision. Spans and the record of unchanged nodes count only for the current one, so a node undo
 * brings back from before a save is written out rather than copied from where it used to be.
 */
export class PageSource {
	/** The text every current span refers to */
	text = '';
	rev = 0;
	/** The spans of the text's top-level blocks the editor shows, in order */
	blocks: readonly TSpan[] = [];
	private frontmatter: TSpan | null = null;
	// What the editor doesn't show and a save keeps, see `titleBlocks`
	private title: readonly TSpan[] = [];
	private pristine = new WeakMap<Node, number>();

	constructor(readonly registry: BlockRegistry) {}

	read(document: TMdDocument, text: string): Node {
		const blocks = shownBlocks(document);
		this.next(text, document.frontmatter?.span ?? null, blocks, titleBlocks(document));
		const doc = readDocument({ ...document, blocks }, text, this.registry, this.rev);
		this.rememberAll(doc);
		return doc;
	}

	/** Blocks of a new parse of the current text, such as an outside change being applied */
	readBlocks(blocks: readonly TMdBlock[]): Node[] {
		const nodes = blocks.map((block) => readBlock(block, this.text, this.registry, this.rev));
		nodes.forEach((node) => this.rememberAll(node));
		return nodes;
	}

	/**
	 * Moves on to a new text, as an outside change brings; nodes read before count as changed. `blocks` are those the
	 * editor shows, without `title`, those of a leading heading that is the page's title.
	 */
	next(
		text: string,
		frontmatter: TSpan | null,
		blocks: readonly { span: TSpan | null }[],
		title: readonly { span: TSpan | null }[]
	): void {
		this.text = text;
		this.frontmatter = frontmatter;
		this.title = spansOf(title);
		this.blocks = spansOf(blocks);
		this.rev += 1;
	}

	/** The index among the text's top-level blocks that a top-level node was read or saved as, `null` for a new one */
	baseIndex(node: Node): number | null {
		const span = spanAt(node, this.rev);
		if (span == null) {
			return null;
		}
		let low = 0;
		let high = this.blocks.length - 1;
		while (low <= high) {
			const middle = (low + high) >> 1;
			const at = this.blocks[middle] ?? span;
			if (at[0] === span[0]) {
				return at[1] === span[1] ? middle : null;
			}
			if (at[0] < span[0]) {
				low = middle + 1;
			} else {
				high = middle - 1;
			}
		}
		return null;
	}

	/**
	 * The edit tree for `doc`, with the plan to apply the answer by. A page's save keeps its title heading first, as
	 * it was; `isPage` false is for blocks on their own, such as copied ones.
	 */
	write(doc: Node, isPage = true): TSave {
		const { edit, plan } = writeDocument(doc, this.registry, {
			rev: this.rev,
			frontmatter: this.frontmatter,
			isPristine: (node) => this.isPristine(node)
		});
		const title = isPage ? this.title : [];
		edit.blocks = [...title.map((span) => ({ span })), ...edit.blocks];
		return { doc, edit, plan, original: this.text, titleCount: title.length };
	}

	isPristine(node: Node): boolean {
		return this.pristine.get(node) === this.rev;
	}

	/**
	 * Takes a save's answer into `tr`, which starts from the document now, `mapping` away from the one saved. Call
	 * `settle` with the transaction's document once it is applied.
	 */
	place(tr: Transaction, save: TSave, output: TMdOutput, mapping: Mapping): number[] {
		const title = output.blocks.slice(0, save.titleCount);
		const blocks = output.blocks.slice(save.titleCount);
		this.next(output.text, output.frontmatter ?? null, blocks, title);
		return placeOutput(
			tr,
			save.plan,
			blocks,
			save.doc,
			mapping,
			save.original,
			output.text,
			this.rev,
			output.is_plain === true
		);
	}

	/** Records the nodes at `positions` of `doc` as equal to the text again, after `place` */
	settle(doc: Node, positions: readonly number[]): void {
		const nodes = nodesByPos(doc);
		for (const pos of positions) {
			const node = nodes.get(pos);
			if (node != null) {
				this.pristine.set(node, this.rev);
			}
		}
	}

	/** Records every block, line, table row and cell in `node`, and itself, as equal to the text */
	rememberAll(node: Node): void {
		if (SPANNED.has(node.type.name)) {
			this.pristine.set(node, this.rev);
		}
		node.descendants((child) => {
			if (SPANNED.has(child.type.name)) {
				this.pristine.set(child, this.rev);
			}
			return !isTextLine(child);
		});
	}

	/** The bytes of a block that equals the text, `null` for a changed or new one */
	bytesOf(node: Node): string | null {
		const span = spanAt(node, this.rev);
		return span != null && this.isPristine(node) ? spanText(this.text, span) : null;
	}
}

/**
 * Marks transactions that apply a save's answer or an outside change: they need no save of their own, and leave the
 * block selection and the caret as they were
 */
export const PLACED = 'kioku-kernel-placed';

export interface TSave {
	doc: Node;
	edit: TEditDocument;
	plan: TPlan[];
	original: string;
	/** How many of the edit's first blocks are the title's, which the plan doesn't hold */
	titleCount: number;
}

/** The page's blocks as the editor shows them: without `titleBlocks` */
export function shownBlocks(document: TMdDocument): TMdBlock[] {
	return document.blocks.slice(titleBlocks(document).length);
}

/**
 * The page's first blocks up to its `leading_heading`, after any empty lines above it, which the editor's parse keeps
 * only while that heading is the page's title (`isHeadingTitle`), shown as the title instead
 */
export function titleBlocks(document: TMdDocument): TMdBlock[] {
	const heading = document.leading_heading?.span;
	return heading != null ? document.blocks.filter((block) => block.span[1] <= heading[1]) : [];
}

function spansOf(blocks: readonly { span: TSpan | null }[]): TSpan[] {
	return blocks.flatMap(({ span }) => (span != null ? [span] : []));
}
