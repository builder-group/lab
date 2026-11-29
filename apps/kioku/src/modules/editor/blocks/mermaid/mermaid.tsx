import { Workflow } from 'lucide-react';
import type React from 'react';
import { defineBlock, type TBlockPartProps } from '../../spec/types';
import { MermaidDiagram, MermaidHeader } from './MermaidDiagram';

const MermaidHeaderPart: React.FC<TBlockPartProps> = (props) => (
	<MermaidHeader source={props.source} />
);

const MermaidPreview: React.FC<TBlockPartProps> = (props) => (
	<MermaidDiagram source={props.source} isDeferred />
);

/** A diagram from a ```` ```mermaid ```` fence, in Capy's card with Expand and Copy */
export const mermaid = defineBlock({
	id: 'mermaid',
	label: 'Mermaid diagram',
	icon: Workflow,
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
		preview: MermaidPreview
	}
});
