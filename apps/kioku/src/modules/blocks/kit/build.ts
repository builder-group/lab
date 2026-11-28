import { InitReady } from '@milkdown/kit/core';
import type { MilkdownPlugin } from '@milkdown/kit/ctx';
import { blockContainerTypes } from '@milkdown/kit/preset/commonmark';
import type { Node, Schema } from '@milkdown/kit/prose/model';
import type { TBlockParts } from '../types';

// Helpers block specs share

/** The block's first line as a paragraph */
export function lineParagraph(parts: TBlockParts, schema: Schema): Node {
	const paragraph = schema.nodes['paragraph'];
	if (paragraph == null) {
		throw new Error('The schema has no paragraph');
	}
	return paragraph.create(null, paragraph.validContent(parts.line) ? parts.line : null);
}

/** A list item with the block's line and nested blocks */
export function listItem(
	parts: TBlockParts,
	schema: Schema,
	attrs: { listType: 'bullet' | 'ordered'; checked: boolean | null }
): Node[] | null {
	const item = schema.nodes['list_item']?.create(attrs, [
		lineParagraph(parts, schema),
		...parts.body
	]);
	return item != null ? [item] : null;
}

/** A text block of `type` with the block's line, its nested blocks following as siblings */
export function textBlock(
	parts: TBlockParts,
	schema: Schema,
	type: string,
	attrs: Record<string, unknown> | null = null
): Node[] | null {
	const nodeType = schema.nodes[type];
	if (nodeType == null) {
		return null;
	}
	const content = nodeType.validContent(parts.line) ? parts.line : null;
	return [nodeType.create(attrs, content), ...parts.body];
}

/** A paragraph holding only an image, which reads as an image block */
export function isImageOnly(node: Node): boolean {
	return node.childCount === 1 && node.firstChild?.type.name === 'image';
}

/** Lets html inside a container become a paragraph, like html at the top level */
export function htmlContainer(name: string): MilkdownPlugin {
	return (ctx) => async () => {
		await ctx.wait(InitReady);
		// Note: no cleanup, since the preset's slice is gone by the time an editor's plugins are removed
		ctx.update(blockContainerTypes.key, (types) => [...types, name]);
	};
}
