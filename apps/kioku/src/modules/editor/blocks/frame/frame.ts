import { SquareDashedIcon } from '@/components';
import { defineBlock } from '../../spec';

/**
 * A container no other block claims, such as `:::acme-quiz@1 Capitals` on a device without its block: a frame labeled
 * with its identity, its title and its Markdown inside editable, as the format says a reader shows one (SPEC 9.7).
 * The directive's name and attributes are kept as read, so a save writes the frame as it was.
 */
export const frame = defineBlock({
	id: 'frame',
	label: 'Block from elsewhere',
	icon: SquareDashedIcon,
	markdown: { directive: '*' },
	content: { line: 'richText', holds: 'blocks' },
	placeholder: () => 'Title',
	view: { className: 'kioku-frame' }
});
