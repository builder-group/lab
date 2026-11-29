import { Sigma } from 'lucide-react';
import type React from 'react';
import { MathView } from '../../../blocks';
import { defineBlock, type TBlockPartProps } from '../../spec/types';

const MathPreview: React.FC<TBlockPartProps> = (props) => (
	<MathView
		source={props.source}
		isDisplay
		placeholder="Empty equation"
		className="kioku-math-display"
	/>
);

/**
 * A block equation, `$$` on lines of its own around its TeX, rendered by KaTeX. Its source shows while the caret is
 * in it; a click on the equation puts the caret there.
 */
export const math = defineBlock({
	id: 'math',
	label: 'Block equation',
	icon: Sigma,
	markdown: { native: 'math' },
	content: { code: true },
	slash: [
		{
			id: 'math',
			label: 'Block equation',
			hint: '$$',
			keywords: ['math', 'latex', 'katex', 'formula', 'tex']
		}
	],
	view: { className: 'kioku-source', dataType: 'math_block', preview: MathPreview }
});
