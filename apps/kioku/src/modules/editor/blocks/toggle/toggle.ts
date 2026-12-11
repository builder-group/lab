import { defineBlock } from '../../spec';

/** `:::toggle Title {heading=2}` … `:::`; `heading` 1 to 3 makes a toggle heading. Open or closed is view state. */
export const toggle = defineBlock({
	id: 'toggle',
	label: 'Toggle list',
	description:
		'A toggle that opens and closes, holding blocks under its title; with `heading` it is a toggle heading, which the outline lists.',
	examples: [
		':::toggle Questions for the landlord {color=purple}\n\n- Who services the boiler?\n- Is there a bike shed?\n\n:::\n',
		':::toggle Week 49 {heading=2}\n\nNothing planned yet.\n\n:::\n'
	],
	icon: 'list-collapse',
	markdown: { directive: 'toggle' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { heading: { type: 'number' } },
	colors: true,
	slash: [
		{
			id: 'toggle',
			label: 'Toggle list',
			hint: '>',
			about: 'Shows and hides what is inside.',
			keywords: ['details', 'collapse']
		},
		...[1, 2, 3].map((level) => ({
			id: `toggle-h${level}`,
			label: `Toggle heading ${level}`,
			about: 'A heading that shows and hides what is inside.',
			attrs: { heading: level },
			keywords: ['collapse'],
			icon: (['toggle-heading-1', 'toggle-heading-2', 'toggle-heading-3'] as const)[level - 1]
		}))
	],
	shortcuts: [{ typed: ['> '], keys: 'Mod-Alt-7' }],
	placeholder: 'Toggle',
	placeholderWhen: { heading: 'Toggle heading {heading}' },
	emptyHint: 'Empty toggle. Click or drop blocks inside.',
	traits: { open: { whenNew: true }, exitsWhenEmpty: true, heading: 'heading' },
	view: { lead: 'triangle', className: 'kioku-toggle' }
});
