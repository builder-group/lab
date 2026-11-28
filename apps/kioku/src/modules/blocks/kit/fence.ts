import type { NodeType, Schema } from '@milkdown/kit/prose/model';
import type { Root } from 'mdast';
import type { TRemarkPlugin } from '../types';
import { visitParents } from './mdast';

/**
 * Blocks written as a fenced code block named after them, such as ` ```kioku-view ` or ` ```mermaid `, read
 * their fence as a `kiokuFence` mdast node instead of `code`, so Milkdown's code block never sees them. Their
 * editor node names the fence in its spec as `kiokuFence`, which lets the code block's language picker turn a
 * code block into such a block.
 */
export const FENCE = 'kiokuFence';

export interface TFenceNode {
	type: typeof FENCE;
	/** The fence's info string, such as `mermaid` */
	name: string;
	value: string;
}

/** A remark transform that reads ` ```name ` fences as `kiokuFence` nodes; one function per name */
export function remarkFence(name: string): TRemarkPlugin {
	return () => (tree: Root) => {
		visitParents(tree, (parent) => {
			parent.children = parent.children.map((child) => {
				const code = child as { type: string; lang?: string | null; value?: string };
				if (code.type !== 'code' || code.lang !== name) {
					return child;
				}
				return {
					type: FENCE,
					name,
					value: code.value ?? '',
					position: child.position
				} as typeof child;
			});
		});
	};
}

/** Whether an mdast node is the fence named `name` */
export function isFence(node: { type: string }, name: string): node is TFenceNode {
	return node.type === FENCE && (node as Partial<TFenceNode>).name === name;
}

/** The editor node a fence named `name` is, if a block reads it */
export function fenceNodeType(schema: Schema, name: string): NodeType | null {
	return Object.values(schema.nodes).find((type) => type.spec['kiokuFence'] === name) ?? null;
}
