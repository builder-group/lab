import type React from 'react';
import { Button, SigmaIcon } from '@/components';
import { defineBlock, type TBlockPartProps } from '../../spec';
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
					variant="default"
					intent="primary"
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
	icon: SigmaIcon,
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
	description: 'A block equation in LaTeX, rendered as math.',
	examples: ['$$\nE = mc^2\n$$\n'],
	icon: 'sigma',
	markdown: { native: 'math' },
	content: { code: true },
	slash: [
		{
			id: 'math',
			label: 'Block equation',
			about: 'A formula on its own line.',
			hint: '$$',
			keywords: ['math', 'latex', 'katex', 'formula', 'tex']
		}
	],
	view: {
		className: 'kioku-source',
		dataType: 'math_block',
		preview: MathPreview,
		source: 'popover',
		handle: { top: '.kioku-source-preview' }
	}
});
