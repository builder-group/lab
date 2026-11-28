import type { Node } from '@milkdown/kit/prose/model';
import type { Transaction } from '@milkdown/kit/prose/state';
import type { Mapping } from '@milkdown/kit/prose/transform';
import type { TEditDocument, TMdBlock, TMdDocument, TMdOutput, TSpan } from '../markdown/ast';
import type { BlockRegistry } from '../spec/registry';
import { placeOutput } from './place';
import { readBlock, readDocument } from './read';
import { spanAt } from './schema';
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
	private frontmatter: TSpan | null = null;
	private pristine = new WeakMap<Node, number>();

	constructor(readonly registry: BlockRegistry) {}

	read(document: TMdDocument, text: string): Node {
		this.next(text, document.frontmatter?.span ?? null);
		const doc = readDocument(document, text, this.registry, this.rev);
		this.rememberAll(doc);
		return doc;
	}

	/** Blocks of a new parse of the current text, such as an outside change being applied */
	readBlocks(blocks: readonly TMdBlock[]): Node[] {
		const nodes = blocks.map((block) => readBlock(block, this.text, this.registry, this.rev));
		nodes.forEach((node) => this.rememberAll(node));
		return nodes;
	}

	/** Moves on to a new text, as an outside change brings; nodes read before count as changed */
	next(text: string, frontmatter: TSpan | null): void {
		this.text = text;
		this.frontmatter = frontmatter;
		this.rev += 1;
	}

	/** The edit tree for `doc`, with the plan to apply the answer by */
	write(doc: Node): TSave {
		const { edit, plan } = writeDocument(doc, this.registry, {
			rev: this.rev,
			frontmatter: this.frontmatter,
			isPristine: (node) => this.isPristine(node)
		});
		return { doc, edit, plan, original: this.text };
	}

	isPristine(node: Node): boolean {
		return this.pristine.get(node) === this.rev;
	}

	/** Whether every block is as read, so a save would change nothing */
	isClean(doc: Node): boolean {
		let isClean = doc.childCount > 0;
		doc.forEach((child) => {
			isClean &&= this.isPristine(child) && spanAt(child, this.rev) != null;
		});
		return isClean;
	}

	/**
	 * Takes a save's answer into `tr`, which starts from the document now, `mapping` away from the one saved. Call
	 * `settle` with the transaction's document once it is applied.
	 */
	place(tr: Transaction, save: TSave, output: TMdOutput, mapping: Mapping): number[] {
		this.next(output.text, output.frontmatter ?? null);
		return placeOutput(tr, save.plan, output.blocks, save.doc, mapping, save.original, output.text, this.rev);
	}

	/** Records the nodes at `positions` of `doc` as equal to the text again, after `place` */
	settle(doc: Node, positions: readonly number[]): void {
		for (const pos of positions) {
			const node = doc.nodeAt(pos);
			if (node != null) {
				this.pristine.set(node, this.rev);
			}
		}
	}

	/** Records every block and line in `node`, and itself, as equal to the text */
	rememberAll(node: Node): void {
		if (node.type.name === 'block' || node.type.name === 'line') {
			this.pristine.set(node, this.rev);
		}
		node.descendants((child) => {
			if (child.type.name === 'block' || child.type.name === 'line') {
				this.pristine.set(child, this.rev);
			}
			return child.type.name !== 'line';
		});
	}

	/** The bytes of a block that equals the text, `null` for a changed or new one */
	bytesOf(node: Node): string | null {
		const span = spanAt(node, this.rev);
		return span != null && this.isPristine(node) ? this.text.slice(span[0], span[1]) : null;
	}
}

export interface TSave {
	doc: Node;
	edit: TEditDocument;
	plan: TPlan[];
	original: string;
}
