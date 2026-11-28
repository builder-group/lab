import { List, ListOrdered, ListTodo } from 'lucide-react';
import { listItem } from '../../kit/build';
import type { TBlockSpec } from '../../types';
import { keepListCaret } from './list-caret';

/*
 * Bulleted, numbered and to-do lists. Milkdown's commonmark and GFM presets define the nodes and Markdown;
 * each item is a block, and consecutive items of one kind are one list in the Markdown.
 */

// A list's items are all blocks; an item's first paragraph is its own line and what follows is nested
const LIST_NESTING = { bullet_list: 0, ordered_list: 0, list_item: 1 };

export const bulletList: TBlockSpec = {
	id: 'bullet',
	label: 'Bulleted list',
	icon: List,
	matches: (node, parent) =>
		node.type.name === 'list_item' &&
		node.attrs['checked'] == null &&
		parent?.type.name !== 'ordered_list',
	nesting: LIST_NESTING,
	color: 'line',
	// For every list: plugins listed by several blocks run once
	editor: () => [keepListCaret],
	menu: { group: 'Basic blocks', hint: '-', keywords: ['bullet', 'unordered', 'ul'] },
	turnInto: (parts, schema) => listItem(parts, schema, { listType: 'bullet', checked: null })
};

export const numberedList: TBlockSpec = {
	id: 'numbered',
	label: 'Numbered list',
	icon: ListOrdered,
	matches: (node, parent) =>
		node.type.name === 'list_item' &&
		node.attrs['checked'] == null &&
		parent?.type.name === 'ordered_list',
	nesting: LIST_NESTING,
	color: 'line',
	menu: { group: 'Basic blocks', hint: '1.', keywords: ['ordered', 'ol'] },
	turnInto: (parts, schema) => listItem(parts, schema, { listType: 'ordered', checked: null })
};

export const todoList: TBlockSpec = {
	id: 'todo',
	label: 'To-do list',
	icon: ListTodo,
	matches: (node) => node.type.name === 'list_item' && node.attrs['checked'] != null,
	nesting: LIST_NESTING,
	color: 'line',
	menu: { group: 'Basic blocks', hint: '[]', keywords: ['todo', 'task', 'checkbox'] },
	turnInto: (parts, schema) =>
		listItem(parts, schema, {
			listType: 'bullet',
			checked: parts.node.attrs['checked'] === true
		})
};
