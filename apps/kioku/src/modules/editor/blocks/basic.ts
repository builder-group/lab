import {
	Code,
	Heading1,
	List,
	ListCollapse,
	ListOrdered,
	ListTodo,
	MessageSquareText,
	Minus,
	Quote,
	Type
} from 'lucide-react';
import { defineBlock } from '../spec/types';

/*
 * The first blocks on the kernel: text, headings, lists and to-dos, toggles and toggle headings, callouts, quotes,
 * dividers and code. Their ids in `slash` match the `/` menu's, `src/modules/blocks/registry.ts`, which the kernel's
 * chrome reuses until the menus read these specs.
 */

export const text = defineBlock({
	id: 'text',
	label: 'Text',
	icon: Type,
	markdown: { native: 'paragraph' },
	content: { line: 'richText' },
	colors: true,
	slash: [{ id: 'text', label: 'Text', keywords: ['paragraph', 'plain'] }],
	shortcuts: [{ keys: 'Mod-Alt-0' }],
	placeholder: 'Press / to insert blocks'
});

export const heading = defineBlock({
	id: 'heading',
	label: 'Heading',
	icon: Heading1,
	markdown: { native: 'heading' },
	content: { line: 'richText' },
	attrs: { level: { type: 'number', default: 1 } },
	colors: true,
	slash: [1, 2, 3].map((level) => ({
		id: `h${level}`,
		label: `Heading ${level}`,
		attrs: { level },
		hint: '#'.repeat(level)
	})),
	shortcuts: [1, 2, 3].map((level) => ({
		typed: [`${'#'.repeat(level)} `],
		keys: `Mod-Alt-${level}`,
		attrs: { level }
	})),
	placeholder: (attrs) => `Heading ${String(attrs['level'] ?? 1)}`,
	view: { className: 'kk-heading' }
});

export const bulleted = defineBlock({
	id: 'bullet',
	label: 'Bulleted list',
	icon: List,
	markdown: { native: 'item', list: 'bullet' },
	content: { line: 'richText', holds: 'blocks' },
	colors: true,
	slash: [{ id: 'bullet', label: 'Bulleted list', hint: '-' }],
	shortcuts: [{ typed: ['- ', '* ', '+ '], keys: 'Mod-Alt-5' }],
	placeholder: 'List',
	view: { lead: 'bullet' }
});

export const numbered = defineBlock({
	id: 'numbered',
	label: 'Numbered list',
	icon: ListOrdered,
	markdown: { native: 'item', list: 'ordered' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { number: { type: 'number' } },
	colors: true,
	slash: [{ id: 'numbered', label: 'Numbered list', hint: '1.' }],
	shortcuts: [{ typed: ['1. ', 'a. ', 'i. '], keys: 'Mod-Alt-6' }],
	placeholder: 'List',
	view: { lead: 'number' }
});

export const todo = defineBlock({
	id: 'todo',
	label: 'To-do list',
	icon: ListTodo,
	markdown: { native: 'item', list: 'todo' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { checked: { type: 'boolean', default: false } },
	colors: true,
	slash: [{ id: 'todo', label: 'To-do list', hint: '[]', keywords: ['task', 'checkbox'] }],
	shortcuts: [{ typed: ['[] ', '[ ] '], keys: 'Mod-Alt-4' }],
	placeholder: 'To-do',
	view: { lead: 'checkbox' }
});

// `:::toggle Title {level=2}` … `:::`; `level` 1 to 3 makes a toggle heading
export const toggle = defineBlock({
	id: 'toggle',
	label: 'Toggle list',
	icon: ListCollapse,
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
			keywords: ['collapse']
		}))
	],
	shortcuts: [{ typed: ['> '], keys: 'Mod-Alt-7' }],
	placeholder: (attrs) =>
		attrs['level'] != null ? `Toggle heading ${String(attrs['level'])}` : 'Toggle',
	emptyHint: 'Empty toggle. Click or drop blocks inside.',
	viewState: { open: { whenNew: true } },
	view: { lead: 'triangle', className: 'kioku-toggle' }
});

// `> [!note] Title {background=red icon=🌱}`, then the callout's blocks
export const callout = defineBlock({
	id: 'callout',
	label: 'Callout',
	icon: MessageSquareText,
	markdown: { native: 'callout' },
	content: { line: 'richText', holds: 'blocks' },
	attrs: { kind: { type: 'string', default: 'note' }, icon: { type: 'string' } },
	colors: true,
	slash: [{ id: 'callout', label: 'Callout', keywords: ['note', 'tip', 'warning', 'admonition'] }],
	view: { lead: 'icon', className: 'kk-callout' }
});

export const quote = defineBlock({
	id: 'quote',
	label: 'Quote',
	icon: Quote,
	markdown: { native: 'quote' },
	content: { line: 'richText', holds: 'blocks' },
	colors: true,
	slash: [{ id: 'quote', label: 'Quote', hint: '"' }],
	shortcuts: [{ typed: ['" '] }],
	placeholder: 'Empty quote',
	view: { className: 'kk-quote' }
});

export const divider = defineBlock({
	id: 'divider',
	label: 'Divider',
	icon: Minus,
	markdown: { native: 'rule' },
	content: 'none',
	slash: [{ id: 'divider', label: 'Divider', hint: '---', keywords: ['rule', 'line'] }],
	view: { className: 'kk-divider' }
});

export const code = defineBlock({
	id: 'code',
	label: 'Code',
	icon: Code,
	markdown: { code: '*' },
	content: { code: true },
	attrs: { info: { type: 'string', default: '' } },
	slash: [{ id: 'code', label: 'Code', hint: '```' }],
	shortcuts: [{ keys: 'Mod-Alt-8' }],
	view: { className: 'kk-code' }
});

/** The blocks the kernel knows, in the order menus list them */
export const BASIC_BLOCKS = [
	text,
	heading,
	bulleted,
	numbered,
	todo,
	toggle,
	code,
	quote,
	callout,
	divider
];
