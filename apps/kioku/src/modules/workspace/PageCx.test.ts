// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toasts } from '@/components';
import { CommandError, type ErrorKind } from '@/environment';
import { PageCx, type TPageEditor } from './PageCx';
import type { WorkspaceCx } from './WorkspaceCx';

// Rust splits the pages, which here have one line of frontmatter
vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	const readPageFile = (text: string) => {
		const frontmatter = '---\ntitle: Garden plan\n---\n';
		return Promise.resolve({
			properties: { title: 'Garden plan' },
			frontmatter,
			isUnreadable: false,
			isHeadingTitle: false,
			body: text.slice(frontmatter.length)
		});
	};
	return { ...original, commands: { readPageFile } };
});

vi.mock('@/components', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/components')>()),
	toasts: { add: vi.fn(() => 'toast'), close: vi.fn() },
	tellError: vi.fn(),
	tryOrTell: vi.fn()
}));

const ON_DISK = '---\ntitle: Garden plan\n---\nTomatoes.\n';
const TYPED = '---\ntitle: Garden plan\n---\nTomatoes. Beans.\n';

/** A stand-in for the workspace with one page on disk, whose next save fails with `kind` when given */
function workspace(kind?: ErrorKind) {
	let disk: string | null = ON_DISK;
	const savePage = vi.fn(
		(
			_page: PageCx,
			content: string,
			_base: string | null,
			_isFrontmatterTyped: boolean
		): Promise<'written'> => {
			disk = content;
			return Promise.resolve('written');
		}
	);
	if (kind != null) {
		savePage.mockImplementationOnce(() => {
			if (kind === 'deletedSinceRead') {
				disk = null;
			}
			return Promise.reject(new CommandError({ kind, message: 'The disk is full.' }));
		});
	}
	const fake = {
		openPages: { add: () => () => {} },
		paths: { pathAfterMoves: (path: string) => Promise.resolve(path) },
		readPage: async () => {
			if (disk == null) {
				throw new Error('No such file');
			}
			const { commands } = await import('@/environment');
			return { text: disk, file: await commands.readPageFile(disk), body: '' };
		},
		content: { savePage },
		tabs: { open: vi.fn() },
		tree: { pageTitle: (path: string) => path },
		versions: { $changes: { get: () => [] } }
	};
	return fake as typeof fake & WorkspaceCx;
}

/** A stand-in for the page's editor, which holds `typed` once the person typed it */
function editor() {
	let typed: string | null = null;
	const fake = {
		currentText: () => typed,
		settle: () => Promise.resolve(),
		receive: vi.fn((text: string) => {
			typed = text;
			return Promise.resolve('applied' as const);
		}),
		focus: vi.fn(),
		type: (text: string) => (typed = text)
	};
	return fake satisfies TPageEditor;
}

async function settled(): Promise<void> {
	for (let i = 0; i < 10; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

describe('PageCx class', () => {
	afterEach(() => vi.clearAllMocks());

	describe('a failed save', () => {
		it.each<ErrorKind>(['io', 'invalid', 'deletedSinceRead'])(
			'should keep the typing on the page and write it again from its base, refused with %s',
			async (kind) => {
				// Prepare
				const files = workspace(kind);
				const page = new PageCx(files, 'garden-plan.md', { isTab: true, isMarkdownMode: false });
				page.mount();
				await settled();
				const typing = editor();
				page.setEditor(typing);
				typing.type('Tomatoes. Beans.\n');

				// Act
				page.save('Tomatoes. Beans.\n');
				await settled();
				// A read after it, as when another write changed the page
				page.reload();
				await settled();

				// Assert
				expect(typing.receive).not.toHaveBeenCalledWith('Tomatoes.\n');
				const toast = vi.mocked(toasts.add).mock.calls.at(-1)?.[0];
				expect(toast?.actionProps?.children).toBe('Write it again');
				(toast?.actionProps?.onClick as () => void)();
				await settled();
				const base = kind === 'deletedSinceRead' ? null : ON_DISK;
				expect(files.content.savePage).toHaveBeenLastCalledWith(page, TYPED, base, true);
			}
		);
	});

	describe('a change Rust wrote', () => {
		it('should write the text before it back from it when ⌘Z takes it back at once', async () => {
			// Prepare
			const files = workspace();
			const page = new PageCx(files, 'garden-plan.md', { isTab: true, isMarkdownMode: false });
			page.mount();
			await settled();
			page.setEditor(editor());

			// Act: the editor takes the change as a step, and ⌘Z's save of the text before follows before any save ran
			page.written('Beans.\n');
			page.save('Tomatoes.\n');
			await settled();

			// Assert
			expect(files.content.savePage).toHaveBeenCalledTimes(1);
			expect(files.content.savePage).toHaveBeenLastCalledWith(
				page,
				ON_DISK,
				'---\ntitle: Garden plan\n---\nBeans.\n',
				false
			);
		});
	});
});
