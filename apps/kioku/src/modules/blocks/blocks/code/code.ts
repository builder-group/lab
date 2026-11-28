import { codeBlockSchema } from '@milkdown/kit/preset/commonmark';
import { keymap } from '@milkdown/kit/prose/keymap';
import type { Node as ProseNode } from '@milkdown/kit/prose/model';
import type { EditorView, NodeView } from '@milkdown/kit/prose/view';
import { $prose, $view } from '@milkdown/kit/utils';
import { Code } from 'lucide-react';
import type { BlockPortals } from '../../kit/BlockPortals';
import { fenceNodeType } from '../../kit/fence';
import type { TBlockSpec } from '../../types';
import { $codeWrap, CodeHeader } from './CodeHeader';
import { codeHighlight } from './highlight';

/**
 * Code: a fenced code block, ` ```lang `, from Milkdown's commonmark preset. It shows as Capy's code card: a
 * header with the language, wrap and copy over plain ProseMirror text, coloured by Shiki in a worker. Fences that
 * are blocks of their own, such as ` ```kioku-view ` and ` ```mermaid `, never reach it: their remark transforms
 * read them first, see `kit/fence.ts`.
 */
export const code: TBlockSpec = {
	id: 'code',
	label: 'Code',
	icon: Code,
	matches: (node) => node.type.name === 'code_block',
	editor: ({ portals }) => [codeView(portals), $prose(() => codeHighlight('code_block')), codeKeys],
	menu: { group: 'Basic blocks', hint: '```', keywords: ['snippet', 'pre', 'fence'] },
	turnInto: (parts, schema) => {
		const node = schema.nodes['code_block']?.create(
			null,
			parts.text !== '' ? schema.text(parts.text) : null
		);
		return node != null ? [node] : null;
	}
};

function codeView(portals: BlockPortals) {
	return $view(codeBlockSchema.node, () => (initial, view: EditorView, getPos) => {
		let current = initial;
		const dom = document.createElement('div');
		dom.className = 'kioku-code';
		const header = document.createElement('div');
		header.className = 'kioku-code-header';
		header.contentEditable = 'false';
		const pre = document.createElement('pre');
		const contentDOM = document.createElement('code');
		pre.append(contentDOM);
		dom.append(header, pre);
		const language = (node: ProseNode): string => String(node.attrs['language'] ?? '');
		const unlisten = $codeWrap.subscribe(({ value }) => {
			dom.toggleAttribute('data-wrap', value);
		});
		const portal = portals.mount(header, CodeHeader, {
			language: language(current),
			getText: () => current.textContent,
			onLanguageChange: (next) => {
				const pos = getPos();
				if (pos == null) {
					return;
				}
				view.dispatch(changeLanguage(view, pos, current, next));
				view.focus();
			}
		});
		return {
			dom,
			contentDOM,
			update: (next) => {
				if (next.type !== current.type) {
					return false;
				}
				if (language(next) !== language(current)) {
					portal.update({ language: language(next) });
				}
				current = next;
				return true;
			},
			stopEvent: (event) => header.contains(event.target as Node | null),
			ignoreMutation: (mutation) =>
				mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
			destroy: () => {
				unlisten();
				portal.unmount();
			}
		} satisfies NodeView;
	});
}

/** Sets a block's language; a language that is a block of its own, such as Mermaid, turns it into that block */
function changeLanguage(view: EditorView, pos: number, node: ProseNode, language: string) {
	const { tr, schema } = view.state;
	const block = fenceNodeType(schema, language);
	if (block == null) {
		return tr.setNodeMarkup(pos, undefined, { ...node.attrs, language });
	}
	if (block.isAtom) {
		return tr.replaceWith(pos, pos + node.nodeSize, block.create({ source: node.textContent }));
	}
	return tr.setNodeMarkup(pos, block, null);
}

/** Tab indents inside a code block instead of leaving it */
const codeKeys = $prose(() =>
	keymap({
		Tab: (state, dispatch) => {
			if (state.selection.$from.parent.type.name !== 'code_block') {
				return false;
			}
			dispatch?.(state.tr.insertText('  '));
			return true;
		}
	})
);
