import { InputRule } from '@milkdown/kit/prose/inputrules';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import type { EditorView, NodeView } from '@milkdown/kit/prose/view';
import { $inputRule, $nodeSchema, $view } from '@milkdown/kit/utils';
import { Radical, Sigma } from 'lucide-react';
import type { BlockPortals, TPortalView } from '../../kit/BlockPortals';
import { inlineGroups } from '../../kit/inline-sets';
import { sourceBlock, type TSourceViewProps } from '../../kit/source-block';
import type { TBlockSpec } from '../../types';
import { InlineMath } from './InlineMath';
import { remarkMath, type TInlineMathNode } from './math-syntax';
import { MathView } from './MathView';

/*
 * Math, as Notion exports it and KaTeX renders it: a block equation is `$$` on lines of its own, an inline one
 * `$…$` in text. Both share their syntax and renderer, so they live together.
 *
 *   $$
 *   E = mc^2
 *   $$
 */

const MathPreview: TPortalView<TSourceViewProps> = (props) => (
	<MathView
		source={props.source}
		isDisplay
		placeholder="Empty equation"
		className="kioku-math-display"
	/>
);

export const mathBlock: TBlockSpec = sourceBlock({
	id: 'math',
	label: 'Block equation',
	icon: Sigma,
	node: 'math_block',
	markdown: {
		remark: [remarkMath],
		match: (node) => node.type === 'math',
		read: (node) => String(node['value'] ?? ''),
		write: (state, source) => {
			// Raw, so the source isn't escaped
			state.addNode('html', undefined, `$$\n${source}\n$$`);
		}
	},
	preview: MathPreview,
	menu: {
		group: 'Basic blocks',
		hint: '$$',
		keywords: ['math', 'latex', 'katex', 'formula', 'tex']
	}
});

export const inlineMath: TBlockSpec = {
	kind: 'inline',
	id: 'inline-math',
	label: 'Inline equation',
	icon: Radical,
	matches: (node) => node.type.name === 'math_inline',
	remark: [remarkMath],
	editor: ({ portals }) => [inlineMathSchema, inlineMathView(portals), inlineMathInputRule],
	menu: { group: 'Basic blocks', keywords: ['math', 'latex', 'katex', 'formula', 'tex'] },
	run: (view) => {
		const type = view.state.schema.nodes['math_inline'];
		if (type != null) {
			view.dispatch(view.state.tr.replaceSelectionWith(type.create()));
		}
	}
};

// MARK: - Inline math

const inlineMathSchema = $nodeSchema('math_inline', () => ({
	// Allowed in the text blocks whose inline set lists it
	group: inlineGroups('inline-math'),
	inline: true,
	atom: true,
	selectable: true,
	attrs: {
		value: { default: '', validate: 'string' },
		delimiter: { default: '$', validate: 'string' }
	},
	parseDOM: [
		{
			tag: 'span[data-type="math-inline"]',
			getAttrs: (dom: HTMLElement) => ({ value: dom.dataset['value'] ?? '' })
		}
	],
	toDOM: (node: ProseNode) => {
		const value = String(node.attrs['value']);
		return ['span', { 'data-type': 'math-inline', 'data-value': value }, value];
	},
	parseMarkdown: {
		match: ({ type }) => type === 'inlineMath',
		runner: (state, node, type) => {
			const math = node as unknown as TInlineMathNode;
			state.addNode(type, { value: math.value, delimiter: math.delimiter ?? '$' });
		}
	},
	toMarkdown: {
		match: (node) => node.type.name === 'math_inline',
		runner: (state, node) => {
			const delimiter = String(node.attrs['delimiter']);
			// Raw, so the source isn't escaped
			state.addNode('html', undefined, `${delimiter}${String(node.attrs['value'])}${delimiter}`);
		}
	}
}));

/** Typing `$$x$$` makes an equation, as in Notion; a single `$` is left alone while typing, since it is often a price */
const inlineMathInputRule = $inputRule(
	(ctx) =>
		new InputRule(/(?<!\$)\$\$([^$\s](?:[^$]*[^$\s])?)\$\$$/, (state, match, start, end) => {
			const value = match[1] ?? '';
			return state.tr.replaceWith(start, end, inlineMathSchema.type(ctx).create({ value }));
		})
);

function inlineMathView(portals: BlockPortals) {
	return $view(inlineMathSchema.node, () => (initial, view: EditorView, getPos) => {
		let current = initial;
		const dom = document.createElement('span');
		dom.className = 'kioku-math-inline';
		dom.contentEditable = 'false';
		const portal = portals.mount(dom, InlineMath, {
			value: String(current.attrs['value']),
			onChange: (value) => {
				const pos = getPos();
				if (pos == null) {
					return;
				}
				const tr =
					value === ''
						? view.state.tr.delete(pos, pos + current.nodeSize)
						: view.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, value });
				const after = value === '' ? pos : pos + current.nodeSize;
				view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after)));
				view.focus();
			}
		});
		return {
			dom,
			update: (next) => {
				if (next.type !== current.type) {
					return false;
				}
				current = next;
				portal.update({ value: String(next.attrs['value']) });
				return true;
			},
			stopEvent: (event) => event.type === 'mousedown',
			ignoreMutation: () => true,
			destroy: () => portal.unmount()
		} satisfies NodeView;
	});
}
