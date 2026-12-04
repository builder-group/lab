import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, type FileEntry } from '@/environment';
import { FileTree } from './FileTree';

vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	return {
		...original,
		commands: {
			fileEntries: vi.fn(),
			pageIcons: vi.fn(),
			pageTitles: vi.fn(),
			readSettings: vi.fn()
		}
	};
});

const fileEntries = vi.mocked(commands.fileEntries);
const NO_SETTINGS = { name: null, favorites: [], propertyTypes: [] };

function page(path: string): FileEntry {
	return {
		path,
		isDir: false,
		kind: 'page',
		companion: null,
		isHidden: false,
		link: null,
		templateOf: null
	};
}

describe('FileTree class', () => {
	beforeEach(() => {
		vi.mocked(commands.pageIcons).mockResolvedValue({});
		vi.mocked(commands.pageTitles).mockResolvedValue({ shown: {}, written: {} });
		vi.mocked(commands.readSettings).mockResolvedValue(NO_SETTINGS);
		fileEntries.mockReset();
	});

	it('should drop an answer older than one already applied', async () => {
		// Prepare
		const listed: number[] = [];
		const tree = new FileTree('/workspace', 'Workspace', (read) => listed.push(read));
		let answerFirst = (_files: FileEntry[]): void => {};
		fileEntries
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
		fileEntries.mockImplementation(() => Promise.resolve([page('Ideas.md'), page('Garden.md')]));
		await tree.refresh();
		const onFiles = vi.fn();
		tree.$files.listen(onFiles);

		// Act
		await tree.refresh();

		// Assert
		expect(onFiles).not.toHaveBeenCalled();
		expect(tree.entry('Ideas.md')).toEqual(page('Ideas.md'));
	});

	it('should title pages as Rust reads them, a page gone since by its last title, and a folder by its name', async () => {
		// Prepare
		const tree = new FileTree('/workspace', 'Workspace', () => {});
		fileEntries.mockResolvedValue([page('garden-plan.md')]);
		vi.mocked(commands.pageTitles)
			.mockResolvedValueOnce({ shown: { 'garden-plan.md': 'Garden plan' }, written: {} })
			.mockResolvedValueOnce({
				shown: { 'ideas/garden-plan.md': 'Garden plan', 'Journal/today.md': 'Today' },
				written: { 'Journal/today.md': '@2026-12-03' }
			});
		await tree.refresh();

		// Act: the page moved, and the next read lists it at its new path
		await tree.refresh();

		// Assert
		expect(tree.titleOf('ideas/garden-plan.md')).toBe('Garden plan');
		expect(tree.titleOf('garden-plan.md')).toBe('Garden plan');
		expect(tree.pageTitle('Journal/2026-11-27')).toBe('2026-11-27');
		expect(tree.titleOf('ideas')).toBe('ideas');
		// A title shows in words, and keeps how `title:` holds it for an Undo
		expect(tree.pageTitle('Journal/today.md')).toBe('Today');
		expect(tree.writtenTitleOf('Journal/today.md')).toBe('@2026-12-03');
		expect(tree.writtenTitleOf('ideas/garden-plan.md')).toBe('Garden plan');
	});

	it('should name the workspace by kioku.yaml, else by its folder', async () => {
		const tree = new FileTree('/workspace', 'Workspace', () => {});
		fileEntries.mockResolvedValue([]);
		vi.mocked(commands.readSettings)
			.mockResolvedValueOnce({ ...NO_SETTINGS, name: 'Garden club' })
			.mockResolvedValueOnce(NO_SETTINGS);

		await tree.refresh();
		const named = tree.$name.get();
		await tree.refresh();

		expect(named).toBe('Garden club');
		expect(tree.$name.get()).toBe('Workspace');
	});
});
