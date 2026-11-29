import { describe, expect, it } from 'vitest';
import type { FromTemplate, PropertyChanges } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';
import { createRow, propertyChange, setRowValue } from './rows';

describe('row writes', () => {
	it('should set a value and remove an empty one, leaving the lines to Rust', async () => {
		const workspace = fakeWorkspace([]);
		const row = { path: 'Books/Dune.md', title: 'Dune', properties: {} };
		await setRowValue(workspace, row, 'Status', 'Done');
		await setRowValue(workspace, row, 'Rating', '');
		await setRowValue(workspace, row, 'Tags', null);
		await setRowValue(workspace, row, 'Read', false);
		expect(workspace.changes).toEqual([
			{ set: { Status: 'Done' }, remove: [] },
			{ set: {}, remove: ['Rating'] },
			{ set: {}, remove: ['Tags'] },
			{ set: { Read: false }, remove: [] }
		]);
		expect(propertyChange('Tags', [])).toEqual({ set: { Tags: [] }, remove: [] });
	});

	it('should start a row from its default template through Rust, with the given values', async () => {
		const workspace = fakeWorkspace(['Templates/Books/Novel.md']);
		const schema = { defaultTemplate: 'Novel' } as TDatabaseSchema;
		const date = new Date(2026, 10, 28);
		await createRow(workspace, 'Books', schema, 'Dune', { Status: 'Reading' }, { date });
		expect(workspace.fromTemplate).toEqual([
			{
				database: 'Books',
				template: 'Novel',
				title: 'Dune',
				properties: { Status: 'Reading' },
				at: '2026-11-28'
			}
		]);
	});

	it('should make an empty row without a template or when its file is gone', async () => {
		const workspace = fakeWorkspace([]);
		const schema = { defaultTemplate: 'Gone' } as TDatabaseSchema;
		await createRow(workspace, 'Books', schema, 'Dune', { Status: 'Reading' });
		await createRow(workspace, 'Books', schema, 'Emma', {}, { template: null });
		expect(workspace.fromTemplate).toEqual([]);
		expect(workspace.created).toEqual([
			['Books', 'Dune', ''],
			['Books', 'Emma', '']
		]);
		expect(workspace.changes[0]).toEqual({ set: { Status: 'Reading' }, remove: [] });
	});
});

/** The parts of `WorkspaceCx` row writes use, recording what they ask Rust for */
function fakeWorkspace(files: string[]): WorkspaceCx & {
	changes: PropertyChanges[];
	created: string[][];
	fromTemplate: FromTemplate[];
} {
	const changes: PropertyChanges[] = [];
	const created: string[][] = [];
	const fromTemplate: FromTemplate[] = [];
	const fake = {
		changes,
		created,
		fromTemplate,
		exists: (path: string) => files.includes(path),
		setProperties: (_path: string, change: PropertyChanges) => {
			changes.push(change);
			return Promise.resolve('');
		},
		// The body as it is, standing in for Rust's frontmatter
		withProperties: (text: string, change: PropertyChanges) => {
			changes.push(change);
			return Promise.resolve(text);
		},
		createFromTemplate: (args: FromTemplate) => {
			fromTemplate.push(args);
			return Promise.resolve(`${args.database}/${args.title}.md`);
		},
		createPage: (folder: string, title: string, content: string) => {
			created.push([folder, title, content]);
			return Promise.resolve(`${folder}/${title}.md`);
		}
	};
	return fake as unknown as WorkspaceCx & typeof fake;
}
