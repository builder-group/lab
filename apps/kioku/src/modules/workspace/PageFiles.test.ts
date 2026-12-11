import { describe, expect, it, vi } from 'vitest';
import { commands, type Listed, type Relocated } from '@/environment';
import { PageFiles } from './PageFiles';
import { PathFollower } from './PathFollower';
import type { WorkspaceCx } from './WorkspaceCx';
import type { WriteGateway } from './WriteGateway';

vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	return { ...original, commands: { retitlePage: vi.fn() } };
});

vi.mock('@/components', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/components')>()),
	tellError: vi.fn()
}));

/** A stand-in for the workspace, with the real `PathFollower`, which follows the renames */
// A write's answer without titles or icons
const NO_NAMES = { titles: { shown: {}, written: {} }, icons: {} };

function workspace() {
	const paths = new PathFollower(
		() => false,
		() => null,
		() => {}
	);
	const fake = {
		root: '/notes',
		paths,
		tree: {
			writtenTitleOf: () => null,
			knowTitle: vi.fn(),
			take: vi.fn(),
			refreshNamesSoon: vi.fn(),
			entry: () => undefined,
			lastAsked: 1
		},
		content: { propertiesWritten: vi.fn(() => Promise.resolve()) },
		openPages: { readsBelow: () => Promise.resolve(), follow: vi.fn() },
		places: { holderOf: () => '' },
		tabs: { followRename: vi.fn() },
		followRenameInPeek: vi.fn(),
		repeats: { run: vi.fn() }
	};
	return fake as typeof fake & WorkspaceCx;
}

function writes(): WriteGateway {
	const fake = {
		record: vi.fn(),
		flush: () => Promise.resolve(),
		refresh: vi.fn(() => Promise.resolve())
	};
	return fake as typeof fake & WriteGateway;
}

function renamed(from: string, to: string): Listed<Relocated> {
	return {
		path: to,
		moves: [{ from, to }],
		rewritten: [],
		tree: { gone: [from], entries: [], names: NO_NAMES }
	};
}

async function settled(): Promise<void> {
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('PageFiles class', () => {
	it('should rename a page where the rename on its way leaves it, when the second names its old path', async () => {
		// Prepare: the first rename held in Rust
		const retitle = vi.mocked(commands.retitlePage);
		let land: (relocated: Listed<Relocated>) => void = () => {};
		retitle.mockImplementationOnce(
			() => new Promise<Listed<Relocated>>((resolve) => (land = resolve))
		);
		retitle.mockImplementationOnce((_root, path) => Promise.resolve(renamed(path, 'untitled.md')));
		const files = new PageFiles(workspace(), writes());

		// Act: the title named, then emptied while the first rename is on its way, both from the path it was read at
		const first = files.rename('ideas.md', 'Garden');
		const second = files.rename('ideas.md', '');
		await settled();
		land(renamed('ideas.md', 'garden.md'));

		// Assert: one after another, the second from where the first left it
		await expect(first).resolves.toBe('garden.md');
		await expect(second).resolves.toBe('untitled.md');
		expect(retitle.mock.calls.map(([, path]) => path)).toEqual(['ideas.md', 'garden.md']);
	});

	it('should rename a page once the values being set on it are written', async () => {
		// Prepare
		const retitle = vi.mocked(commands.retitlePage);
		retitle.mockReset();
		retitle.mockResolvedValueOnce(renamed('ideas.md', 'garden.md'));
		let land = (): void => {};
		const parts = workspace();
		parts.content.propertiesWritten.mockReturnValueOnce(
			new Promise<void>((resolve) => (land = resolve))
		);

		// Act
		const renaming = new PageFiles(parts, writes()).rename('ideas.md', 'Garden');
		await settled();

		// Assert
		expect(retitle).not.toHaveBeenCalled();
		land();
		await expect(renaming).resolves.toBe('garden.md');
	});

	it('should list a move from its answer and read no file list after it, only the names it may change', async () => {
		// Prepare
		vi.mocked(commands.retitlePage).mockResolvedValueOnce(renamed('ideas.md', 'garden.md'));
		const parts = workspace();
		const gateway = writes();
		const files = new PageFiles(parts, gateway);

		// Act
		await files.rename('ideas.md', 'Garden');

		// Assert
		expect(parts.tree.take).toHaveBeenCalledOnce();
		expect(gateway.refresh).toHaveBeenCalledExactlyOnceWith(
			['garden.md'],
			expect.objectContaining({ isTreeTaken: true })
		);
		expect(parts.tree.refreshNamesSoon).toHaveBeenCalledOnce();
	});
});
