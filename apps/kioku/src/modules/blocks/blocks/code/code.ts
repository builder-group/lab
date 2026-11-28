import { Code } from 'lucide-react';
import type { TBlockSpec } from '../../types';

/**
 * Code: a fenced code block, from Milkdown's commonmark preset and shown by Crepe's CodeMirror view. It holds
 * `plainText`, which Milkdown's node already does.
 */
export const code: TBlockSpec = {
	id: 'code',
	label: 'Code',
	icon: Code,
	matches: (node) => node.type.name === 'code_block',
	menu: { group: 'Basic blocks', hint: '```', keywords: ['snippet', 'pre', 'fence'] },
	turnInto: (parts, schema) => {
		const node = schema.nodes['code_block']?.create(
			null,
			parts.text !== '' ? schema.text(parts.text) : null
		);
		return node != null ? [node] : null;
	}
};
