import type React from 'react';
import { defineBlock, optionValue, type TBlockPartProps, type TChoiceOption } from '../../spec';
import { MermaidDiagram, MermaidToolbar } from './MermaidDiagram';

/**
 * What a diagram shows, Notion's Code, Preview and Split in its hover toolbar: its code, the diagram or both. Preview by
 * default, as GitHub and Obsidian draw a Mermaid fence, so a page reads as its diagrams and their code shows while
 * they are edited
 */
const SHOW: TChoiceOption = {
	key: 'show',
	label: 'Show',
	icon: 'rows-2',
	type: 'choice',
	choices: [
		{ value: 'code', label: 'Code', icon: 'code' },
		{ value: 'preview', label: 'Preview', icon: 'eye' },
		{ value: 'split', label: 'Split', icon: 'rows-2' }
	],
	default: 'preview',
	stored: 'attribute',
	place: 'toolbar'
};

const MermaidToolbarPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, source, setAttrs, openMenu, readOnly } = props;
	return (
		<MermaidToolbar
			source={source}
			show={readOnly ? null : { option: SHOW, attrs, setAttrs }}
			onMore={readOnly ? undefined : openMenu}
		/>
	);
};

/** The diagram alone, or under its code in Split, and nothing in Code; `data-show` tells the card's CSS when its code shows */
const MermaidPreview: React.FC<TBlockPartProps> = (props) => {
	const show = optionValue(SHOW, props.attrs, null);
	return (
		<div data-show={show}>
			{show !== 'code' ? <MermaidDiagram source={props.source} isDeferred /> : null}
		</div>
	);
};

/** A diagram from a ```` ```mermaid ```` fence, in code's card with its tools on hover */
export const mermaid = defineBlock({
	id: 'mermaid',
	label: 'Mermaid diagram',
	description:
		'A Mermaid diagram drawn from its source, which shows while the caret is in it, or with `show=code` only its code and with `show=split` its code with the diagram under it.',
	examples: [
		'```mermaid\ngraph TD\n  Seed --> Sprout\n```\n',
		'```mermaid {show=split}\ngraph TD\n  Seed --> Sprout\n```\n'
	],
	icon: 'workflow',
	markdown: { code: 'mermaid' },
	content: { code: true },
	attrs: { info: { type: 'string', default: 'mermaid' }, show: { type: 'string' } },
	group: 'Media',
	slash: [
		{
			id: 'mermaid',
			label: 'Mermaid diagram',
			keywords: ['diagram', 'chart', 'flowchart', 'sequence']
		}
	],
	options: [SHOW],
	view: {
		className: 'kioku-source',
		dataType: 'mermaid',
		header: MermaidToolbarPart,
		preview: MermaidPreview,
		handle: { top: ':scope' }
	}
});
