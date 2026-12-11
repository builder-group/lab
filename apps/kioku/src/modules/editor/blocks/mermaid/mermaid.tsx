import type React from 'react';
import { defineBlock, optionValue, type TBlockPartProps, type TChoiceOption } from '../../spec';
import { MermaidDiagram, MermaidToolbar } from './MermaidDiagram';

/**
 * What a diagram shows, Notion's Code, Preview and Split in its hover toolbar: its code, the diagram, or the code with
 * the diagram under it. How the page is arranged for whoever reads it, so it is the block's, written in its fence as
 * `{show=…}` as Notion keeps it in the block, and Split, Notion's own, by default, written as nothing; in Preview the
 * code shows while the caret is in it.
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
	default: 'split',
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

/**
 * The diagram alone, or under its code in Split, and nothing in Code; `data-show` tells the card's CSS when its code
 * shows
 */
const MermaidPreview: React.FC<TBlockPartProps> = (props) => {
	const show = optionValue(SHOW, props.attrs);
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
		'A Mermaid diagram drawn from its source, with its code above it, or with `show=preview` alone, its code showing while the caret is in it, and with `show=code` only its code.',
	examples: [
		'```mermaid\ngraph TD\n  Seed --> Sprout\n```\n',
		'```mermaid {show=preview}\ngraph TD\n  Seed --> Sprout\n```\n'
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
			about: 'A diagram drawn from text.',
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
