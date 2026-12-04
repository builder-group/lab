import { ListCollapseIcon } from '@/components';
import { defineBlock } from '../../spec';
import { ToggleHeading1, ToggleHeading2, ToggleHeading3 } from './icons';

/** `:::toggle Title {level=2}` … `:::`; `level` 1 to 3 makes a toggle heading. Open or closed is view state. */
export const toggle = defineBlock({
	id: 'toggle',
	label: 'Toggle list',
	icon: ListCollapseIcon,
	markdown: { directive: 'toggle' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { level: { type: 'number' } },
	colors: true,
	slash: [
		{ id: 'toggle', label: 'Toggle list', hint: '>', keywords: ['details', 'collapse'] },
		...[1, 2, 3].map((level) => ({
			id: `toggle-h${level}`,
			label: `Toggle heading ${level}`,
			attrs: { level },
			keywords: ['collapse'],
			icon: [ToggleHeading1, ToggleHeading2, ToggleHeading3][level - 1]
		}))
	],
	shortcuts: [{ typed: ['> '], keys: 'Mod-Alt-7' }],
	placeholder: (attrs) =>
		attrs['level'] != null ? `Toggle heading ${String(attrs['level'])}` : 'Toggle',
	emptyHint: 'Empty toggle. Click or drop blocks inside.',
	traits: { open: { whenNew: true }, exitsWhenEmpty: true, heading: 'level' },
	view: { lead: 'triangle', className: 'kioku-toggle' }
});
