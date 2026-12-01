import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, type FileEntry } from '@/environment';
import { FileTree } from './FileTree';

vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	return {
		...original,
		commands: {
			listFiles: vi.fn(),
			pageIcons: vi.fn(),
			pageTitles: vi.fn(),
			pageOrders: vi.fn(),
			readText: vi.fn()
		}
	};
});

const listFiles = vi.mocked(commands.listFiles);

function page(path: string): FileEntry {
	return { path, isDir: false, kind: 'page', companion: null, isHidden: false };
}

describe('FileTree class', () => {
	beforeEach(() => {
		vi.mocked(commands.pageIcons).mockResolvedValue({});
		vi.mocked(commands.pageTitles).mockResolvedValue({});
		vi.mocked(commands.pageOrders).mockResolvedValue({});
		vi.mocked(commands.readText).mockResolvedValue('');
		listFiles.mockReset();
	});

	it('should drop an answer older than one already applied', async () => {
		// Prepare
		const listed: number[] = [];
		const tree = new FileTree('/workspace', 'Workspace', (read) => listed.push(read));
		let answerFirst = (_files: FileEntry[]): void => {};
		listFiles
			.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)))
			.mockResolvedValueOnce([page('Ideas.md'), page('Garden.md')]);

		// Act: the second read answers first, then the first with the files before
		const first = tree.refresh();
		await tree.refresh();
		answerFirst([page('Ideas.md')]);
		await first;

		// Assert
		expect(tree.$files.get().map((file) => file.path)).toEqual(['Ideas.md', 'Garden.md']);
		expect(tree.has('Garden.md')).toBe(true);
		expect(listed).toEqual([2]);
	});

	it('should keep the file list when a read lists the same files', async () => {
		// Prepare
		const tree = new FileTree('/workspace', 'Workspace', () => {});
		listFiles.mockImplementation(() => Promise.resolve([page('Ideas.md'), page('Garden.md')]));
		await tree.refresh();
		const onFiles = vi.fn();
		tree.$files.listen(onFiles);

		// Act
		await tree.refresh();

		// Assert
		expect(onFiles).not.toHaveBeenCalled();
		expect(tree.entry('Ideas.md')).toEqual(page('Ideas.md'));
	});

	it('should name the workspace by kioku.yaml, else by its folder', async () => {
		const tree = new FileTree('/workspace', 'Workspace', () => {});
		const settings = { ...page('kioku.yaml'), kind: 'attachment' as const };
		listFiles.mockResolvedValueOnce([settings]).mockResolvedValueOnce([]);
		vi.mocked(commands.readText).mockResolvedValue('name: Garden club\n');

		await tree.refresh();
		const named = tree.$name.get();
		await tree.refresh();

		expect(named).toBe('Garden club');
		expect(tree.$name.get()).toBe('Workspace');
	});
});
