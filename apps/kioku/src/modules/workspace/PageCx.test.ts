// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toasts } from '@/components';
import { CommandError, commands, type ErrorKind, type PropertyChanges } from '@/environment';
import { OpenPages } from './OpenPages';
import { PageCx, type TPageEditor } from './PageCx';
import type { WorkspaceCx } from './WorkspaceCx';

// Rust splits the pages, whose frontmatter here is lines of `key: value`, and writes properties into it
vi.mock('@/environment', async (importOriginal) => {
	const original = await importOriginal<typeof import('@/environment')>();
	const fileOf = (text: string) => {
		const end = text.indexOf('---\n', 4) + 4;
		const frontmatter = text.slice(0, end);
		const lines = frontmatter.split('\n').filter((line) => line.includes(': '));
		return {
			properties: Object.fromEntries(lines.map((line) => line.split(': '))),
			links: {},
			frontmatter,
			isUnreadable: false,
			isHeadingTitle: false,
			body: text.slice(end)
		};
	};
	const commands = {
		readPageFile: (text: string) => Promise.resolve(fileOf(text)),
		withProperties: (text: string, changes: { set: Record<string, string> }) => {
			const { properties, body } = fileOf(text);
			const lines = Object.entries({ ...properties, ...changes.set });
			const written = lines.map(([key, value]) => `${key}: ${value}\n`).join('');
			return Promise.resolve(`---\n${written}---\n${body}`);
		}
	};
	return { ...original, commands };
});

vi.mock('@/components', async (importOriginal) => ({
	...(await importOriginal<typeof import('@/components')>()),
	toasts: { add: vi.fn(() => 'toast'), close: vi.fn() },
	tellError: vi.fn(),
	tryOrTell: vi.fn()
}));

const ON_DISK = '---\ntitle: Garden plan\n---\nTomatoes.\n';
const TYPED = '---\ntitle: Garden plan\n---\nTomatoes. Beans.\n';
const AGENT_EDIT = '---\ntitle: Garden plan\n---\nTomatoes. Peppers.\n';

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
		openPages: new OpenPages(),
		paths: { pathAfterMoves: (path: string) => Promise.resolve(path) },
		readPage: async () => {
			if (disk == null) {
				throw new Error('No such file');
			}
			const { commands } = await import('@/environment');
			return { text: disk, file: await commands.readPageFile(disk), body: '' };
		},
		content: { savePage, setProperties: vi.fn() },
		tabs: { open: vi.fn() },
		tree: { pageTitle: (path: string) => path, has: () => disk != null },
		versions: { $changes: { get: () => [] } },
		/** Writes `text` to the page's file, as an agent does */
		writeOutside: (text: string) => (disk = text)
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
				const page = new PageCx(files, 'garden-plan.md', { isTab: true, isTextMode: false });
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

	describe('property changes', () => {
		/**
		 * The page with its date set to three days in a row, where `meanwhile` happens as each next one is asked for,
		 * and the changes Rust refused, since what the page showed wasn't what is on disk
		 */
		async function changeTwice(meanwhile: (page: PageCx, answer: () => void) => void) {
			const files = workspace();
			let disk = '---\ntitle: Garden plan\nDate: 1 Dec\n---\nTomatoes.\n';
			const fileOf = async () => ({
				text: disk,
				file: await commands.readPageFile(disk),
				body: ''
			});
			files.readPage = fileOf;
			const answers: (() => void)[] = [];
			const refused: unknown[] = [];
			files.content.setProperties.mockImplementation(
				async (_path: string, changes: PropertyChanges, shown: Record<string, unknown>) => {
					if (shown['Date'] !== (await fileOf()).file.properties['Date']) {
						refused.push(changes.set);
						throw new Error('It changed since it was read');
					}
					disk = await commands.withProperties(disk, changes);
					const text = disk;
					await new Promise<void>((resolve) => answers.push(resolve));
					return text;
				}
			);
			const page = new PageCx(files, 'garden-plan.md', { isTab: true, isTextMode: false });
			page.mount();
			await settled();
			const set = (day: string) =>
				page.setProperties({ set: { Date: day }, remove: [], empty: [], rename: [] });
			set('2 Dec');
			await settled();
			meanwhile(page, () => answers.shift()?.());
			set('3 Dec');
			await settled();
			meanwhile(page, () => answers.shift()?.());
			set('4 Dec');
			await settled();
			while (answers.length > 0) {
				answers.shift()?.();
				await settled();
			}
			return { page, refused, disk: () => disk };
		}

		it('should keep every one where the page is read again between two', async () => {
			const { page, refused, disk } = await changeTwice((page) => page.reload());

			expect(refused).toEqual([]);
			expect(disk()).toContain('Date: 4 Dec\n');
			expect(page.$file.get()?.properties['Date']).toBe('4 Dec');
		});

		it('should keep every one where the one before is answered as the next is asked for', async () => {
			const { page, refused, disk } = await changeTwice((_page, answer) => answer());

			expect(refused).toEqual([]);
			expect(disk()).toContain('Date: 4 Dec\n');
			expect(page.$file.get()?.properties['Date']).toBe('4 Dec');
		});
	});

	describe('a change Rust wrote', () => {
		it('should write the text before it back from it when ⌘Z takes it back at once', async () => {
			// Prepare
			const files = workspace();
			const page = new PageCx(files, 'garden-plan.md', { isTab: true, isTextMode: false });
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

	describe('a page opened again', () => {
		it('should show the read it closed with at once', async () => {
			// Prepare
			const files = workspace();
			const close = new PageCx(files, 'garden-plan.md', { isTab: true, isTextMode: false }).mount();
			await settled();
			close();
			await settled();

			// Act
			const page = new PageCx(files, 'garden-plan.md', { isTab: true, isTextMode: false });
			page.mount();

			// Assert
			expect(page.$file.get()?.body).toBe('Tomatoes.\n');
		});

		it('should keep no read that a change told as the page closes overtook', async () => {
			// Prepare
			const files = workspace();
			const { openPages } = files;
			const close = new PageCx(files, 'garden-plan.md', { isTab: true, isTextMode: false }).mount();
			await settled();

			// Act: the change arrives while the page writes its typing as it closes
			close();
			files.writeOutside(AGENT_EDIT);
			openPages.reload(['garden-plan.md'], null, true);
			await settled();

			// Assert
			expect(openPages.lastRead('garden-plan.md')).toBeNull();
		});

		it('should keep no read older than a change told while its read again was on its way', async () => {
			// Prepare
			const files = workspace();
			const { openPages } = files;
			const close = new PageCx(files, 'garden-plan.md', { isTab: true, isTextMode: false }).mount();
			await settled();

			// Act: the page closes before it read the change again
			files.writeOutside(AGENT_EDIT);
			openPages.reload(['garden-plan.md'], null, true);
			close();
			await settled();

			// Assert
			expect(openPages.lastRead('garden-plan.md')?.text).not.toBe(ON_DISK);
		});
	});
});
