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
// A write's answer without titles or icons
const NO_NAMES = { titles: { shown: {}, written: {} }, icons: {} };

const NO_SETTINGS = { name: null, favorites: [], propertyTypes: [], isNewer: false };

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

// A title's inline nodes as Rust reads them
const TODAY = [{ type: 'date', start: '2026-12-03', span: { start: 0, end: 11 } }];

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

	it('should show the page that introduces a database as the database, with its icon unless it has its own', async () => {
		// Prepare
		const tree = new FileTree('/workspace', 'Workspace', () => {});
		const database = (path: string): FileEntry => ({
			...page(path),
			isDir: true,
			kind: 'database',
			companion: `${path}.md`
		});
		fileEntries.mockResolvedValue([
			database('Daily'),
			{ ...page('Daily.md'), companion: 'Daily' },
			database('Weekly'),
			{ ...page('Weekly.md'), companion: 'Weekly' },
			{ ...page('Trips.md'), companion: 'Trips' }
		]);
		const sun = { value: '☀️', isFile: false };
		vi.mocked(commands.pageIcons).mockResolvedValue({ 'Daily': sun, 'Weekly.md': sun });

		// Act
		await tree.refresh();

		// Assert
		expect(tree.iconOwner('Daily.md')).toBe('Daily');
		expect(tree.iconOwner('Weekly.md')).toBe('Weekly.md');
		expect(tree.iconOwner('Weekly')).toBe('Weekly.md');
		expect(tree.iconOwner('Trips.md')).toBeNull();
		expect(tree.shownKind('Daily.md')).toBe('database');
		expect(tree.shownKind('Trips.md')).toBe('page');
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
				written: { 'Journal/today.md': { title: '@2026-12-03', parts: JSON.stringify(TODAY) } }
			});
		await tree.refresh();

		// Act: the page moved, and the next read lists it at its new path
		await tree.refresh();

		// Assert
		expect(tree.titleOf('ideas/garden-plan.md')).toBe('Garden plan');
		expect(tree.titleOf('garden-plan.md')).toBe('Garden plan');
		expect(tree.pageTitle('Journal/2026-11-27')).toBe('2026-11-27');
		expect(tree.titleOf('ideas')).toBe('ideas');
		// A title shows in words, and keeps how `title:` holds it for an Undo and for where it is edited
		expect(tree.pageTitle('Journal/today.md')).toBe('Today');
		expect(tree.writtenTitleOf('Journal/today.md')).toBe('@2026-12-03');
		expect(tree.titleLine('Journal/today.md')).toEqual({ parts: TODAY });
		expect(tree.writtenTitleOf('ideas/garden-plan.md')).toBe('Garden plan');
		expect(tree.titleLine('ideas/garden-plan.md')).toEqual({ text: 'Garden plan' });

		// Act: a rename of the same file answers a title that is its words
		tree.take({
			gone: [],
			entries: [],
			names: { titles: { shown: { 'Journal/today.md': 'A day' }, written: {} }, icons: {} }
		});

		// Assert
		expect(tree.titleLine('Journal/today.md')).toEqual({ text: 'A day' });
	});

	it("should list a write's change at once, with titles following moves, and drop a read asked before it", async () => {
		// Prepare: a read on its way when a move answers
		const listed: number[] = [];
		const tree = new FileTree('/workspace', 'Workspace', (read) => listed.push(read));
		fileEntries.mockResolvedValueOnce([page('Ideas.md'), page('garden.md')]);
		vi.mocked(commands.pageTitles).mockResolvedValueOnce({
			shown: { 'Ideas.md': 'Ideas', 'garden.md': 'Garden' },
			written: {}
		});
		await tree.refresh();
		let answerRead = (_files: FileEntry[]): void => {};
		fileEntries.mockReturnValueOnce(new Promise((resolve) => (answerRead = resolve)));
		const before = tree.refresh();

		// Act: `garden.md` moved into `Ideas`, a folder new beside its page
		tree.take(
			{
				gone: ['garden.md'],
				entries: [
					{ ...page('Ideas'), isDir: true, kind: 'folder', after: null },
					{ ...page('Ideas/garden.md'), after: null }
				],
				names: NO_NAMES
			},
			[{ from: 'garden.md', to: 'Ideas/garden.md' }]
		);
		const taken = tree.$files.get().map((file) => file.path);
		answerRead([page('Ideas.md'), page('garden.md')]);
		await before;

		// Assert
		expect(taken).toEqual(['Ideas', 'Ideas/garden.md', 'Ideas.md']);
		expect(tree.$files.get().map((file) => file.path)).toEqual(taken);
		expect(tree.isPage('Ideas/garden.md')).toBe(true);
		expect(tree.isPage('Ideas')).toBe(false);
		expect(tree.has('garden.md')).toBe(false);
		expect(tree.titleOf('Ideas/garden.md')).toBe('Garden');
		expect(tree.titleOf('garden.md')).toBe('Garden');
		expect(listed).toEqual([1, 3]);
	});

	it('should keep a favorite that moved among the favorites at its new path', async () => {
		// Prepare
		const tree = new FileTree('/workspace', 'Workspace', () => {});
		fileEntries.mockResolvedValueOnce([page('garden.md'), page('lisbon.md')]);
		vi.mocked(commands.readSettings).mockResolvedValueOnce({
			...NO_SETTINGS,
			favorites: ['garden.md', 'lisbon.md']
		});
		await tree.refresh();

		// Act
		tree.take(
			{ gone: ['lisbon.md'], entries: [{ ...page('porto.md'), after: null }], names: NO_NAMES },
			[{ from: 'lisbon.md', to: 'porto.md' }]
		);

		// Assert
		expect(tree.$favorites.get()).toEqual(['garden.md', 'porto.md']);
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
