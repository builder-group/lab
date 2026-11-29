import { Fragment, type Node, type Schema } from '@milkdown/kit/prose/model';
import { Step, StepMap, StepResult, type Mappable } from '@milkdown/kit/prose/transform';

/**
 * Sets the attributes of many nodes in one step, leaving every position where it was. A save's answer and an outside
 * change move the spans of every block after an edit; one `setNodeMarkup` per block would make a step per block,
 * each copying the page's list of blocks, which is quadratic on a long page. This rebuilds only the nodes on the
 * way to those it sets, once.
 */
export class AttrsStep extends Step {
	private readonly positions: readonly number[];

	/** `updates` are new attributes by the position before each node, never a text node's */
	constructor(readonly updates: ReadonlyMap<number, Record<string, unknown>>) {
		super();
		this.positions = [...updates.keys()].sort((a, b) => a - b);
	}

	override apply(doc: Node): StepResult {
		return StepResult.ok(doc.copy(this.rebuild(doc.content, 0)));
	}

	override getMap(): StepMap {
		return StepMap.empty;
	}

	override invert(doc: Node): Step {
		const old = new Map<number, Record<string, unknown>>();
		for (const pos of this.positions) {
			const node = doc.nodeAt(pos);
			if (node != null) {
				old.set(pos, node.attrs);
			}
		}
		return new AttrsStep(old);
	}

	override map(mapping: Mappable): Step | null {
		const mapped = new Map<number, Record<string, unknown>>();
		for (const [pos, attrs] of this.updates) {
			const result = mapping.mapResult(pos, 1);
			if (!result.deletedAfter) {
				mapped.set(result.pos, attrs);
			}
		}
		return new AttrsStep(mapped);
	}

	override toJSON(): unknown {
		return { stepType: 'kiokuAttrs', updates: [...this.updates] };
	}

	static override fromJSON(_schema: Schema, json: unknown): AttrsStep {
		const { updates } = json as { updates: [number, Record<string, unknown>][] };
		return new AttrsStep(new Map(updates));
	}

	/** `content` starting at `start`, with the nodes it holds updates for rebuilt and the rest kept as they are */
	private rebuild(content: Fragment, start: number): Fragment {
		const children: Node[] = [];
		let isChanged = false;
		content.forEach((child, offset) => {
			const pos = start + offset;
			if (!this.hasWithin(pos, pos + child.nodeSize)) {
				children.push(child);
				return;
			}
			isChanged = true;
			const attrs = this.updates.get(pos) ?? child.attrs;
			const inner = child.isLeaf ? child.content : this.rebuild(child.content, pos + 1);
			children.push(child.type.create(attrs, inner, child.marks));
		});
		return isChanged ? Fragment.fromArray(children) : content;
	}

	/** Whether an update falls in `[from, to)` */
	private hasWithin(from: number, to: number): boolean {
		let low = 0;
		let high = this.positions.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if ((this.positions[middle] ?? 0) < from) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		const first = this.positions[low];
		return first != null && first < to;
	}
}

Step.jsonID('kiokuAttrs', AttrsStep);
