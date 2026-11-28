import { createState } from 'feature-state';
import { describe, expect, it } from 'vitest';
import type { FileChange } from '@/environment';
import type { WorkspaceCx } from '../workspace';
import { renameOptionInRows, setRowValue } from './rows';

describe('row writes', () => {
	it('should change only the edited property', async () => {
		const workspace = fakeWorkspace({
			'Books/Dune.md': '---\nStatus: Reading\nRating: 4\n---\nNotes\n'
		});
		await setRowValue(workspace, 'Books/Dune.md', 'Status', 'Done');
		expect(workspace.files['Books/Dune.md']).toBe('---\nStatus: Done\nRating: 4\n---\nNotes\n');
	});

	it('should refuse a row whose frontmatter can’t be read instead of dropping its keys', async () => {
		const text = '---\nStatus: Reading\nAuthor: [Herbert\n---\nNotes\n';
		const workspace = fakeWorkspace({ 'Books/Dune.md': text });
		await expect(setRowValue(workspace, 'Books/Dune.md', 'Status', 'Done')).rejects.toThrow(
			"frontmatter of Dune can't be read"
		);
		expect(workspace.files['Books/Dune.md']).toBe(text);
	});

	it('should refuse a row that changed outside Kioku', async () => {
		const workspace = fakeWorkspace({ 'Books/Dune.md': '---\nStatus: Reading\n---\n' }, [
			'Books/Dune.md'
		]);
		await expect(setRowValue(workspace, 'Books/Dune.md', 'Status', 'Done')).rejects.toThrow(
			'Dune changed outside Kioku. Review the change first.'
		);
		expect(workspace.writes).toEqual([]);
	});

	it('should write no row of an option rename when one of them can’t take it', async () => {
		const workspace = fakeWorkspace({
			'Books/Dune.md': '---\nStatus: Reading\n---\n',
			'Books/Emma.md': '---\nStatus: Reading\nAuthor: [Austen\n---\n'
		});
		await expect(
			renameOptionInRows(workspace, 'Books', 'Status', 'Reading', 'Started')
		).rejects.toThrow("frontmatter of Emma can't be read");
		expect(workspace.writes).toEqual([]);
	});
});

/** The parts of `WorkspaceCx` row writes use, over files in memory */
function fakeWorkspace(
	files: Record<string, string>,
	outside: string[] = []
): WorkspaceCx & { files: Record<string, string>; writes: string[] } {
	const writes: string[] = [];
	const changes: FileChange[] = outside.map((path) => ({
		path,
		state: 'modified',
		origin: 'outside',
		agents: [],
		base: null,
		id: null
	}));
	const fake = {
		files,
		writes,
		versions: { $outside: createState(changes) },
		read: (path: string) => Promise.resolve(files[path] ?? ''),
		// Each write must carry the text it was made from, which Rust merges a write that landed since with
		write: (path: string, content: string, base: string | null) => {
			if (base !== (files[path] ?? null)) {
				return Promise.reject(new Error(`${path} was written from text it doesn't have`));
			}
			writes.push(path);
			files[path] = content;
			return Promise.resolve();
		},
		update: (path: string, change: (text: string) => string) => {
			const text = files[path] ?? '';
			const next = change(text);
			if (next !== text) {
				writes.push(path);
				files[path] = next;
			}
			return Promise.resolve();
		},
		queryRows: () =>
			Promise.resolve({
				matching: Object.keys(files).length,
				total: Object.keys(files).length,
				rows: Object.keys(files).map((path) => ({ path, title: path, properties: {} }))
			})
	};
	return fake as unknown as WorkspaceCx & typeof fake;
}
