import type React from 'react';
import {
	defineBlock,
	useDiagramShow,
	type TBlockPartProps,
	type TChoiceOption,
	type TDiagramShow
} from '../../spec';
import { MermaidDiagram, MermaidToolbar } from './MermaidDiagram';

/**
 * What a diagram shows, Notion's Code, Preview and Split in its hover toolbar: its code, the diagram, or the code with
 * the diagram under it, Split by default as in Notion. The person's way of reading the page, kept on this device for
 * the page (`state/diagram-show.ts`), never in the file; in Preview the code shows while the caret is in it.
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
	stored: 'attribute',
	place: 'toolbar'
};

const MermaidToolbarPart: React.FC<TBlockPartProps> = (props) => {
	const { source, openMenu, readOnly, pagePath } = props;
	const { show, setShow } = useDiagramShow(pagePath);
	return (
		<MermaidToolbar
			source={source}
			// The toolbar's option, drawn from the device's choice rather than the block's attributes
			show={{
				option: SHOW,
				attrs: { show },
				setAttrs: (change) => setShow((change['show'] as TDiagramShow | undefined) ?? 'split')
			}}
			onMore={readOnly ? undefined : openMenu}
		/>
	);
};

/** The diagram alone, or under its code in Split, and nothing in Code; `data-show` tells the card's CSS when its code shows */
const MermaidPreview: React.FC<TBlockPartProps> = (props) => {
	const { show } = useDiagramShow(props.pagePath);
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
		'A Mermaid diagram drawn from its source, shown with its code, alone or as only its code, as the person reading the page picks on their device.',
	examples: ['```mermaid\ngraph TD\n  Seed --> Sprout\n```\n'],
	icon: 'workflow',
	markdown: { code: 'mermaid' },
	content: { code: true },
	attrs: { info: { type: 'string', default: 'mermaid' } },
	group: 'Media',
	slash: [
		{
			id: 'mermaid',
			label: 'Mermaid diagram',
			keywords: ['diagram', 'chart', 'flowchart', 'sequence']
		}
	],
	view: {
		className: 'kioku-source',
		dataType: 'mermaid',
		header: MermaidToolbarPart,
		preview: MermaidPreview,
		handle: { top: ':scope' }
	}
});
