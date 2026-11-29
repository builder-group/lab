import { MessageSquareText } from 'lucide-react';
import type React from 'react';
import { defineBlock, type TBlockPartProps } from '../../spec/types';
import { calloutIcon } from './callout-line';
import { CalloutIcon } from './CalloutIcon';

/** The callout's emoji, which opens the emoji picker and writes the pick as `{icon=…}` */
const CalloutIconPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, setAttrs, host, pagePath, readOnly } = props;
	return (
		<CalloutIcon
			emoji={calloutIcon(attrs)}
			onPick={(icon) => setAttrs({ icon })}
			host={host}
			pagePath={pagePath}
			readOnly={readOnly}
		/>
	);
};

/** `> [!note] Title {background=red icon=🌱}`, then the callout's blocks */
export const callout = defineBlock({
	id: 'callout',
	label: 'Callout',
	icon: MessageSquareText,
	markdown: { native: 'callout' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { kind: { type: 'string', default: 'note' }, icon: { type: 'string' } },
	colors: true,
	group: 'Kioku',
	slash: [{ id: 'callout', label: 'Callout', keywords: ['note', 'tip', 'warning', 'admonition'] }],
	view: { lead: 'icon', className: 'kk-callout kioku-callout', leadPart: CalloutIconPart }
});
