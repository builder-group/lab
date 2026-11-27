import type { BlockEditFeatureConfig } from '@milkdown/crepe/feature/block-edit';
import { commandsCtx, editorViewCtx } from '@milkdown/kit/core';
import type { Ctx } from '@milkdown/kit/ctx';
import {
	addBlockTypeCommand,
	clearTextInCurrentBlockCommand,
	wrapInBlockTypeCommand
} from '@milkdown/kit/preset/commonmark';
import { calloutSchema, kiokuViewSchema, toggleSchema } from './blocks';

/** Notion's familiar block names, plus Kioku's callout, toggle, linked view and page link */
export const SLASH_MENU: BlockEditFeatureConfig = {
	textGroup: {
		label: 'Basic blocks',
		text: { label: 'Text' },
		h1: { label: 'Heading 1' },
		h2: { label: 'Heading 2' },
		h3: { label: 'Heading 3' },
		h4: null,
		h5: null,
		h6: null,
		quote: { label: 'Quote' },
		divider: { label: 'Divider' }
	},
	listGroup: {
		label: 'Lists',
		bulletList: { label: 'Bulleted list' },
		orderedList: { label: 'Numbered list' },
		taskList: { label: 'To-do list' }
	},
	advancedGroup: {
		label: 'Advanced',
		image: null,
		math: null,
		codeBlock: { label: 'Code' },
		table: { label: 'Table' }
	},
	buildMenu: (builder) => {
		builder
			.getGroup('text')
			.addItem('callout', {
				label: 'Callout',
				icon: icon(
					'<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>'
				),
				onRun: (ctx: Ctx) => {
					const commands = ctx.get(commandsCtx);
					commands.call(clearTextInCurrentBlockCommand.key);
					commands.call(wrapInBlockTypeCommand.key, { nodeType: calloutSchema.type(ctx) });
				}
			})
			.addItem('toggle', {
				label: 'Toggle list',
				icon: icon('<path d="m9 18 6-6-6-6"/>'),
				onRun: (ctx: Ctx) => {
					const commands = ctx.get(commandsCtx);
					commands.call(clearTextInCurrentBlockCommand.key);
					commands.call(wrapInBlockTypeCommand.key, { nodeType: toggleSchema.type(ctx) });
				}
			})
			.addItem('page-link', {
				label: 'Link to page',
				icon: icon(
					'<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>'
				),
				onRun: (ctx: Ctx) => {
					const commands = ctx.get(commandsCtx);
					commands.call(clearTextInCurrentBlockCommand.key);
					const view = ctx.get(editorViewCtx);
					view.dispatch(view.state.tr.insertText('[['));
				}
			});
		builder.addGroup('database', 'Database').addItem('linked-view', {
			label: 'Linked view of database',
			icon: icon(
				'<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>'
			),
			onRun: (ctx: Ctx) => {
				const commands = ctx.get(commandsCtx);
				commands.call(clearTextInCurrentBlockCommand.key);
				commands.call(addBlockTypeCommand.key, { nodeType: kiokuViewSchema.type(ctx) });
			}
		});
	}
};

function icon(paths: string): string {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}
