import { Sigma } from 'lucide-react';
import type React from 'react';
import { Button } from '@/components';
import { defineBlock, type TBlockPartProps } from '../../spec/types';
import { MediaPlaceholder, type TMediaKind } from '../media/MediaPlaceholder';
import { MathView } from './MathView';

/**
 * The rendered equation, which stays while its TeX is edited in the popover under it and follows the typing, with the
 * popover's Done; an empty one is Notion's "Add a TeX equation" bar
 */
const MathPreview: React.FC<TBlockPartProps> = (props) => {
	const { source, host, readOnly, edit, select } = props;
	return (
		<>
			{source.trim() === '' ? (
				<MediaPlaceholder
					kind={EQUATION_KIND}
					host={host}
					readOnly={readOnly}
					isNew={false}
					onPick={() => {}}
					onOpen={edit}
				/>
			) : (
				<MathView source={source} isDisplay placeholder="" className="kioku-math-display" />
			)}
			{!readOnly ? (
				<Button
					variant="solid"
					intent="accent"
					size="xs"
					className="kioku-source-done"
					onMouseDown={(event) => event.preventDefault()}
					onClick={select}
				>
					Done ↵
				</Button>
			) : null}
		</>
	);
};

const EQUATION_KIND: TMediaKind = {
	icon: Sigma,
	label: 'Add a TeX equation',
	width: 400,
	link: { placeholder: '', button: '', hint: '' }
};

/**
 * A block equation, `$$` on lines of its own around its TeX, rendered by KaTeX. A click, or Enter on the selected
 * block, opens its TeX in a popover under it, as Notion's; Enter there is Done and Shift+Enter a new line.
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
	view: {
		className: 'kioku-source',
		dataType: 'math_block',
		preview: MathPreview,
		source: 'popover'
	}
});
