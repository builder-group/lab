import type { Node } from 'mdast';

/** An mdast node with children, as the blocks' remark transforms rewrite them */
export interface TParent extends Node {
	children: Node[];
}

/** Calls `visit` with every node that has children, parents before their children */
export function visitParents(node: Node, visit: (parent: TParent) => void): void {
	const children = (node as Partial<TParent>).children;
	if (!Array.isArray(children)) {
		return;
	}
	visit(node as TParent);
	for (const child of (node as TParent).children) {
		visitParents(child, visit);
	}
}
