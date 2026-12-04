import { ListIcon, ListOrderedIcon, ListTodoIcon } from '@/components';
import { defineBlock } from '../../spec';

/*
 * Lists: bulleted, numbered and to-do items. A list exists only in the file: consecutive items are sibling blocks,
 * and a numbered run counts from its first item's number.
 */

export const bulleted = defineBlock({
	id: 'bullet',
	label: 'Bulleted list',
	description: 'An item of a bulleted list, which holds the blocks nested under it.',
	examples: ['- Milk\n- Bread\n  - Rye\n'],
	icon: ListIcon,
	markdown: { native: 'item', list: 'bullet' },
	content: { line: 'richText', holds: 'blocks' },
	colors: true,
	slash: [
		{ id: 'bullet', label: 'Bulleted list', hint: '-', keywords: ['unordered', 'ul'], suggested: 5 }
	],
	shortcuts: [{ typed: ['- ', '* ', '+ '], keys: 'Mod-Alt-5' }],
	placeholder: 'List',
	traits: { exitsWhenEmpty: true },
	view: { lead: 'bullet' }
});

export const numbered = defineBlock({
	id: 'numbered',
	label: 'Numbered list',
	description: "An item of a numbered list, counted from the first item's number.",
	examples: ['1. Preheat the oven\n2. Knead the dough\n'],
	icon: ListOrderedIcon,
	markdown: { native: 'item', list: 'ordered' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { number: { type: 'number' } },
	colors: true,
	slash: [{ id: 'numbered', label: 'Numbered list', hint: '1.', keywords: ['ordered', 'ol'] }],
	shortcuts: [{ typed: ['1. ', 'a. ', 'i. '], keys: 'Mod-Alt-6' }],
	placeholder: 'List',
	traits: { exitsWhenEmpty: true },
	view: { lead: 'number' }
});

export const todo = defineBlock({
	id: 'todo',
	label: 'To-do list',
	description: 'A to-do with a checkbox, which holds the blocks nested under it.',
	examples: ['- [ ] Water the plants\n- [x] Buy seeds\n'],
	icon: ListTodoIcon,
	markdown: { native: 'item', list: 'todo' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { checked: { type: 'boolean', default: false } },
	colors: true,
	slash: [
		{ id: 'todo', label: 'To-do list', hint: '[]', keywords: ['task', 'checkbox'], suggested: 4 }
	],
	shortcuts: [{ typed: ['[] ', '[ ] '], keys: 'Mod-Alt-4' }],
	placeholder: 'To-do',
	isPlaceholderAtCaret: true,
	traits: { check: 'checked', exitsWhenEmpty: true },
	view: { lead: 'checkbox' }
});
