import type React from 'react';
import { APP_BLOCK_GROUP, defineBlock, type TBlockPartProps } from '../../spec';
import { calloutIcon, NO_CALLOUT_ICON } from './callout-line';
import { CalloutIcon } from './CalloutIcon';

/** The callout's emoji, which opens the emoji picker and writes the pick as `{icon=…}`, and Remove as `{icon=none}` */
const CalloutIconPart: React.FC<TBlockPartProps> = (props) => {
	const { attrs, setAttrs, host, pagePath, readOnly } = props;
	return (
		<CalloutIcon
			emoji={calloutIcon(attrs)}
			onPick={(icon) => setAttrs({ icon })}
			onRemove={() => setAttrs({ icon: NO_CALLOUT_ICON })}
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
	description:
		"A callout, GitHub's and Obsidian's alert, with an emoji, a title and the blocks it holds, gray unless it has a background. `icon=none` leaves out the emoji.",
	examples: [
		'> [!tip] Budget {background=green icon=💶}\n> 600 € for both.\n',
		'> [!note] {icon=none}\n> Without an emoji.\n'
	],
	icon: 'message-square-text',
	markdown: { native: 'callout' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { kind: { type: 'string', default: 'note' }, icon: { type: 'string' } },
	colors: true,
	// Gray as Notion's are, and a border without a fill with `background=default`
	defaultBackground: 'gray',
	group: APP_BLOCK_GROUP,
	slash: [
		{
			id: 'callout',
			label: 'Callout',
			about: 'Text in a colored box with an icon.',
			keywords: ['note', 'tip', 'warning', 'admonition'],
			suggested: 2
		}
	],
	actions: [{ id: 'edit-icon', label: 'Edit icon', icon: 'smile' }],
	// As Notion's: an empty callout says what to do while the caret is in it
	placeholder: 'Press / to insert blocks',
	isPlaceholderAtCaret: true,
	view: {
		className: 'kk-callout kioku-callout',
		leadPart: CalloutIconPart,
		handle: { top: ':scope' }
	}
});
