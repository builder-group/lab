import type React from 'react';
import { WorkflowIcon } from '@/components';
import { defineBlock, type TBlockPartProps } from '../../spec';
import { MermaidDiagram, MermaidHeader } from './MermaidDiagram';

const MermaidHeaderPart: React.FC<TBlockPartProps> = (props) => (
	<MermaidHeader source={props.source} />
);

const MermaidPreview: React.FC<TBlockPartProps> = (props) => (
	<MermaidDiagram source={props.source} isDeferred />
);

/** A diagram from a ```` ```mermaid ```` fence, in a card with Expand and Copy */
export const mermaid = defineBlock({
	id: 'mermaid',
	label: 'Mermaid diagram',
	description: 'A Mermaid diagram, drawn from its source.',
	examples: ['```mermaid\ngraph TD\n  Seed --> Sprout\n```\n'],
	icon: WorkflowIcon,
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
		header: MermaidHeaderPart,
		preview: MermaidPreview,
		handle: { top: ':scope' }
	}
});
