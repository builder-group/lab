import { describe, expect, it } from 'vitest';
import type { PropertyChanges } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import type { TDatabaseSchema } from './database';
import { createRow, propertyChange, setRowValue } from './rows';

describe('row writes', () => {
	it('should set a value and remove an empty one, leaving the lines to Rust', async () => {
		const workspace = fakeWorkspace({});
		await setRowValue(workspace, 'Books/Dune.md', 'Status', 'Done');
		await setRowValue(workspace, 'Books/Dune.md', 'Rating', '');
		await setRowValue(workspace, 'Books/Dune.md', 'Tags', null);
		await setRowValue(workspace, 'Books/Dune.md', 'Read', false);
		expect(workspace.changes).toEqual([
			{ set: { Status: 'Done' }, remove: [] },
			{ set: {}, remove: ['Rating'] },
			{ set: {}, remove: ['Tags'] },
			{ set: { Read: false }, remove: [] }
		]);
		expect(propertyChange('Tags', [])).toEqual({ set: { Tags: [] }, remove: [] });
	});

	it('should start a row from its template, the given values over the presets', async () => {
		const workspace = fakeWorkspace({
			'Templates/Books/Novel.md':
				'---\nStatus: To read\nTags: [Fiction]\n---\n## Notes on {{title}}\n'
		});
		const schema = { defaultTemplate: 'Novel' } as TDatabaseSchema;
		await createRow(workspace, 'Books', schema, 'Dune', { Status: 'Reading' });
		expect(workspace.changes).toEqual([
			{ set: { Status: 'Reading', Tags: ['Fiction'] }, remove: [] }
		]);
		expect(workspace.created).toEqual([['Books', 'Dune', '## Notes on Dune\n']]);
	});
});

/** The parts of `WorkspaceCx` row writes use, recording what they ask Rust for */
function fakeWorkspace(
	files: Record<string, string>
): WorkspaceCx & { changes: PropertyChanges[]; created: string[][] } {
	const changes: PropertyChanges[] = [];
	const created: string[][] = [];
	const fake = {
		changes,
		created,
		read: (path: string) =>
			files[path] != null ? Promise.resolve(files[path]) : Promise.reject(new Error('No file')),
		setProperties: (_path: string, change: PropertyChanges) => {
			changes.push(change);
			return Promise.resolve('');
		},
		// The body as it is, standing in for Rust's frontmatter
		withProperties: (text: string, change: PropertyChanges) => {
			changes.push(change);
			return Promise.resolve(text);
		},
		createPage: (folder: string, title: string, content: string) => {
			created.push([folder, title, content]);
			return Promise.resolve(`${folder}/${title}.md`);
		}
	};
	return fake as unknown as WorkspaceCx & typeof fake;
}
