import { beforeEach, describe, expect, it, vi } from 'vitest';
import { commands, type FileEntry, type LinkTarget } from '@/environment';
import { FileTree } from './FileTree';
import { LinkResolver, splitBlockLink, type TWatchedLink } from './LinkResolver';

vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	return { ...original, commands: { resolveLinks: vi.fn() } };
});

const resolveLinks = vi.mocked(commands.resolveLinks);

function entry(path: string, kind: FileEntry['kind'], companion: string | null = null): FileEntry {
	return {
		path,
		isDir: kind === 'folder' || kind === 'database',
		kind,
		companion,
		isHidden: false,
		link: null,
		templateOf: null
	};
}

/** A resolver over a tree listing `files`, as after a read of them */
function resolverOver(files: FileEntry[]): { links: LinkResolver; tree: FileTree } {
	const tree = new FileTree('/workspace', 'Workspace', () => {});
	const links = new LinkResolver('/workspace', tree);
	tree.$files.set(files);
	links.filesListed();
	return { links, tree };
}

// Answers each link as the page of its name
function answerByName(): void {
	resolveLinks.mockImplementation((_root, _from, values) =>
		Promise.resolve(values.map((value): LinkTarget => ({ kind: 'page', path: `${value}.md` })))
	);
}

describe('LinkResolver class', () => {
	beforeEach(() => {
		resolveLinks.mockReset();
	});

	it('should resolve the links asked for in one moment in one call per linking page', async () => {
		// Prepare
		answerByName();
		const { links } = resolverOver([entry('Ideas.md', 'page'), entry('Garden.md', 'page')]);

		// Act
		const found = await Promise.all([
			links.resolve('Journal.md', 'Ideas'),
			links.resolve('Journal.md', 'Garden'),
			links.resolve('Ideas.md', 'Garden')
		]);

		// Assert
		expect(found.map((target) => target.kind === 'page' && target.path)).toEqual([
			'Ideas.md',
			'Garden.md',
			'Garden.md'
		]);
		expect(resolveLinks).toHaveBeenCalledTimes(2);
		expect(resolveLinks).toHaveBeenCalledWith('/workspace', 'Journal.md', ['Ideas', 'Garden']);
	});

	it('should keep an answer until pages or databases come, go or move, but not other files', async () => {
		// Prepare
		answerByName();
		const { links, tree } = resolverOver([entry('Ideas.md', 'page')]);
		await links.resolve('Journal.md', 'Ideas');

		// Act
		tree.$files.set([...tree.$files.get(), entry('photo.png', 'attachment')]);
		links.filesListed();
		await links.resolve('Journal.md', 'Ideas');
		const callsWithImage = resolveLinks.mock.calls.length;
		tree.$files.set([...tree.$files.get(), entry('Garden.md', 'page')]);
		links.filesListed();
		await links.resolve('Journal.md', 'Ideas');

		// Assert
		expect(callsWithImage).toBe(1);
		expect(resolveLinks).toHaveBeenCalledTimes(2);
		expect(links.$revision.get()).toBe(2);
	});

	it('should ask again after a failed answer', async () => {
		resolveLinks.mockRejectedValueOnce(new Error('index busy'));
		answerByName();
		const { links } = resolverOver([entry('Ideas.md', 'page')]);

		await expect(links.resolve('Journal.md', 'Ideas')).rejects.toThrow('index busy');
		const found = await links.resolve('Journal.md', 'Ideas');

		expect(found).toEqual({ kind: 'page', path: 'Ideas.md' });
	});

	it("should show a database's icon for a link to the page that introduces it", async () => {
		// Prepare
		answerByName();
		const { links, tree } = resolverOver([
			entry('Daily.md', 'page', 'Daily'),
			entry('Daily', 'database', 'Daily.md')
		]);
		tree.$icons.set({ Daily: { value: '📅', isFile: false } });
		const seen: TWatchedLink[] = [];

		// Act
		const stop = links.watch('Journal.md', 'Daily', (link) => seen.push(link));
		await vi.waitFor(() => expect(seen).toHaveLength(1));
		stop();

		// Assert
		expect(seen[0]).toEqual({
			target: { kind: 'page', path: 'Daily.md' },
			icon: { value: '📅', isFile: false },
			iconOwner: 'Daily',
			isDatabase: true
		});
	});
});

describe('splitBlockLink function', () => {
	it('should split a link to a block into its page and anchor, and leave a link to a page whole', () => {
		expect(splitBlockLink('van/wiring#^fuses')).toEqual({ target: 'van/wiring', anchor: 'fuses' });
		expect(splitBlockLink('van/wiring')).toEqual({ target: 'van/wiring', anchor: null });
		expect(splitBlockLink('van/wiring#Fuses')).toEqual({
			target: 'van/wiring#Fuses',
			anchor: null
		});
	});
});
