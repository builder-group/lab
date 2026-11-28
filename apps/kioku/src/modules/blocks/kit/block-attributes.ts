import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { JSONRecord, SerializerState } from '@milkdown/kit/transformer';
import type { $NodeSchema } from '@milkdown/kit/utils';
import type { Data, Node, Parent, Root, Text } from 'mdast';
import {
	COLOR_ATTR_SPECS,
	colorAttrsText,
	colorDOMAttrs,
	splitTrailingAttributes,
	toColorAttrs,
	type TAttributes
} from './attributes';
import { visitParents } from './mdast';

/*
 * Attributes at the end of a text block's first line, `Title {color=blue}`, for paragraphs and headings, and so for
 * list items and quotes, whose first line is a paragraph. Blocks whose first line isn't a paragraph of their own,
 * callouts and toggles, read and write theirs themselves with the same parser.
 */

/** Where a remark transform leaves attributes it read for the editor's node */
export interface TAttributesData extends Data {
	attributes?: TAttributes;
}

/** Moves `{…}` at the end of every paragraph's and heading's first line into the node's data */
export function remarkBlockAttributes() {
	return (tree: Root): void => {
		visitParents(tree, (parent) => {
			if (parent.type === 'paragraph' || parent.type === 'heading') {
				takeLineAttributes(parent as Parent);
			}
		});
	};
}

/** Takes `{…}` off the end of a text block's first line, `null` when it has none */
export function takeLineAttributes(block: Parent): TAttributes | null {
	const children = block.children as Node[];
	// The text the first line ends with, and where in it the line ends
	let index = children.length - 1;
	let end: number | null = null;
	for (let i = 0; i < children.length; i++) {
		const child = children[i] as Node;
		if (child.type === 'break') {
			index = i - 1;
			break;
		}
		const value = child.type === 'text' ? (child as Text).value : '';
		if (value.includes('\n')) {
			index = i;
			end = value.indexOf('\n');
			break;
		}
	}
	const last = children[index];
	if (last?.type !== 'text') {
		return null;
	}
	const text = last as Text;
	const cut = end ?? text.value.length;
	const split = splitTrailingAttributes(text.value.slice(0, cut));
	if (split == null) {
		return null;
	}
	text.value = split.text + text.value.slice(cut);
	if (text.value === '') {
		children.splice(index, 1);
	}
	block.data = { ...block.data, attributes: split.attributes } as TAttributesData;
	return split.attributes;
}

/** The attributes a remark transform read for a node, if any */
export function attributesOf(node: Node): TAttributes | null {
	return (node.data as TAttributesData | undefined)?.attributes ?? null;
}

/**
 * A text block's schema, such as CommonMark's paragraph, taking Notion's colours and other attributes from the end
 * of its first line. `mdast.attrs` gives the editor node's attrs besides them, and `write.props` the mdast node's
 * props when it is written with attributes.
 */
export function withBlockAttributes<T extends string>(
	schema: $NodeSchema<T>,
	mdast: { type: string; attrs: (node: Node) => Record<string, unknown> },
	write: { type: string; props: (node: ProseNode) => JSONRecord }
): $NodeSchema<T> {
	return schema.extendSchema((previous) => (ctx) => {
		const base = previous(ctx);
		return {
			...base,
			attrs: { ...base.attrs, ...COLOR_ATTR_SPECS },
			parseDOM: base.parseDOM?.map((rule) => ({
				...rule,
				getAttrs: (dom: HTMLElement) => {
					const attrs = rule.getAttrs?.(dom as never);
					if (attrs === false) {
						return false;
					}
					return {
						...attrs,
						color: dom.dataset['color'] ?? null,
						background: dom.dataset['background'] ?? null
					};
				}
			})),
			toDOM: (node) => {
				const [tag, attrs, ...rest] = base.toDOM?.(node) as [string, object, ...unknown[]];
				return [tag, { ...attrs, ...colorDOMAttrs(node.attrs) }, ...rest] as never;
			},
			parseMarkdown: {
				match: (node) => node.type === mdast.type,
				runner: (state, node, type) => {
					state.openNode(type, { ...mdast.attrs(node), ...toColorAttrs(attributesOf(node)) });
					if (node.children != null) {
						state.next(node.children);
					} else {
						state.addText(String(node['value'] ?? ''));
					}
					state.closeNode();
				}
			},
			toMarkdown: {
				match: base.toMarkdown.match,
				runner: (state, node) => {
					const attributes = colorAttrsText(node.attrs);
					// An empty line has no text to end, and ` {…}` alone would read back as text
					if (attributes === '' || node.content.size === 0) {
						base.toMarkdown.runner(state, node);
						return;
					}
					state.openNode(write.type, undefined, write.props(node));
					writeLineWithAttributes(state, node, attributes);
					state.closeNode();
				}
			}
		};
	});
}

/**
 * A text block's content with ` {…}` at the end of its first line, dropping a trailing hard break, or its content
 * alone when `attributes` is empty
 */
export function writeLineWithAttributes(
	state: SerializerState,
	node: ProseNode,
	attributes: string
): void {
	const content =
		node.lastChild?.type.name === 'hardbreak'
			? node.content.cut(0, node.content.size - node.lastChild.nodeSize)
			: node.content;
	let lineEnd = content.size;
	content.forEach((child, offset) => {
		if (lineEnd !== content.size) {
			return;
		}
		if (child.type.name === 'hardbreak') {
			lineEnd = offset;
		} else if (child.isText && child.text?.includes('\n') === true) {
			lineEnd = offset + child.text.indexOf('\n');
		}
	});
	state.next(content.cut(0, lineEnd));
	if (attributes !== '') {
		state.addNode('html', undefined, ` ${attributes}`);
	}
	if (lineEnd < content.size) {
		state.next(content.cut(lineEnd));
	}
}
