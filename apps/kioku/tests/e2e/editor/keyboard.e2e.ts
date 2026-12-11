import { devices, type Page } from '@playwright/test';
import {
	createWorkspace,
	editor,
	expect,
	guard,
	settled,
	sidebar,
	test,
	toggle,
	type TWorkspace
} from '../test';

/*
 * Writing a page without the mouse, as in Notion: one case per row of the keyboard spec, by its id (TX3, Q1 and
 * the like, see docs/behavior.md). Each case opens a page, puts the caret in the line reading `at` (or in the
 * title), presses `keys` and types `X`, so the file afterwards shows where the caret went. A case that ends on a
 * selected block, in the title or in another page checks that instead of typing. The rows that need no window,
 * keys at a line's edges, are unit tests in src/modules/editor/ops/typing.test.ts; these need arrows, Escape, block
 * selection, the title, dialogs, another page or the browser's own Backspace.
 *
 * The cases share one workspace and window per worker, each on a page of its own, since loading the app for each
 * would cost more than the case itself. Cases that read or change the title, which names the page, or that leave a
 * dialog open get a fresh workspace of their own.
 */

interface TCase {
	/** The spec's id, and `I?` when the row is Notion's behavior as inferred, not yet checked in Notion by hand */
	id: string;
	does: string;
	/** Kioku's own behavior, where Notion does otherwise or nothing; see "Where Kioku differs" in docs/behavior.md */
	own?: true;
	md: string;
	/** The line the caret starts in, by its text, or the title, and where in it: an offset, or its end */
	at: { line: string; offset?: number | 'end' } | { title: number | 'end' };
	keys: string[];
	/** The page's file afterwards, with `X` typed where the caret ended; left out, the file is as it started */
	expect?: string;
	/** Instead of typing: the block selected afterwards, by its kind */
	selected?: string;
	/** Instead of typing in the text: `X` is typed in the title of the page `Blocks`, which must then read this */
	title?: string;
	/** Instead of typing: the page that opened, by its title */
	opens?: string;
	/** Instead of typing: a dialog shows, by its name */
	dialog?: string;
	/** The page `Blocks` was renamed to this title, and the file is read from there */
	renamed?: string;
}

const MOD = 'ControlOrMeta';
const CODE = '```\ncode\n```\n';
const TABLE = '| a | b |\n| - | - |\n| c | d |\n';
const ROWS = '| a | b |\n| - | - |\n| c | d |\n| e | f |\n';

// One row per line, as the spec's tables are
// prettier-ignore
const CASES: TCase[] = [
	// MARK: Text
	{ id: 'TX3', does: 'Enter at the start leaves an empty line above', md: 'Line {color=red}\n', at: { line: 'Line', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: 'X\n\nLine {color=red}\n' },
	{ id: 'TX6', does: 'Backspace below a divider selects it', md: 'One\n\n---\n\nAfter\n', at: { line: 'After', offset: 0 }, keys: ['Backspace'], selected: 'divider' },
	{ id: 'TX7', does: 'Backspace on an empty line below code deletes the line', md: `${CODE}\nAb\n`, at: { line: 'Ab' }, keys: ['Backspace', 'Backspace', 'Backspace'], expect: '```\ncodeX\n```\n' },
	{ id: 'TX13', does: '↓ on the last line goes into the next block', md: 'One\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Home'], expect: 'One\n\nXTwo\n' },
	{ id: 'TX14', does: '↓ onto a divider selects it', md: 'One\n\n---\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown'], selected: 'divider' },
	{ id: 'TX14', does: '↓ past a selected divider goes on to the next line', md: 'One\n\n---\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'ArrowDown'], expect: 'One\n\n---\n\nXTwo\n' },
	{ id: 'TX14', does: '↑ onto a divider selects it', md: 'One\n\n---\n\nTwo\n', at: { line: 'Two', offset: 0 }, keys: ['ArrowUp'], selected: 'divider' },
	{ id: 'TX15', does: '↑ on the first line goes to the title', md: 'One\n', at: { line: 'One', offset: 1 }, keys: ['ArrowUp'], title: 'BlocksX' },
	{ id: 'TX16', does: '← at the start of the first block goes to the title', md: 'One\n', at: { line: 'One', offset: 0 }, keys: ['ArrowLeft'], title: 'BlocksX' },
	{ id: 'TX17', does: 'Esc selects the block', md: 'One\n', at: { line: 'One' }, keys: ['Escape'], selected: 'text' },
	{ id: 'TX17', does: 'Typing over the selected block changes nothing, and Enter goes back to its end', md: 'One\n', at: { line: 'One' }, keys: ['Escape', 'y', 'z', 'Enter'], expect: 'OneX\n' },

	// MARK: Headings
	{ id: 'H3', does: 'Enter at the start leaves text above', md: 'One\n\n# Title\n', at: { line: 'Title', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: 'One\n\nX\n\n# Title\n' },

	// MARK: Lists and to-dos
	{ id: 'BL3', does: 'Enter at the start pushes the bullet down with its blocks', md: '- One\n  - Child\n', at: { line: 'One', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: '- X\n- One\n  - Child\n' },
	{ id: 'TD14', does: 'Enter at the start pushes the to-do down, checked', md: '- [x] Done\n', at: { line: 'Done', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: '- [ ] X\n- [x] Done\n' },

	// MARK: Toggles
	{ id: 'TG3', does: 'Enter at the start pushes the toggle down with its blocks', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: `${toggle('X')}\n\n${toggle('Tog', 'Child')}\n` },
	{ id: 'TG4', does: 'Enter on an empty toggle turns it into text', md: `${toggle('T')}\n`, at: { line: 'T' }, keys: ['Backspace', 'Enter'], expect: 'X\n' },
	{ id: 'TG16', does: 'Enter on an empty last line inside a toggle leaves it', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: [`${MOD}+Enter`, 'ArrowDown', 'End', 'Enter', 'Enter'], expect: `${toggle('Tog', 'Child')}\n\nX\n` },

	// MARK: Quotes
	{ id: 'Q3', does: 'Enter at the start pushes the quote down', md: '> Said\n', at: { line: 'Said', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: 'X\n\n> Said\n' },
	{ id: 'Q4', does: 'Enter on an empty quote turns it into text', md: '> S\n', at: { line: 'S' }, keys: ['Backspace', 'Enter'], expect: 'X\n' },

	// MARK: Callouts
	{ id: 'CO3', does: "Enter at the start of a callout's line leaves its own line empty to type in, its text nested", md: '> [!note]\n> Body\n', at: { line: 'Body', offset: 0 }, keys: ['Enter', 'ArrowUp'], expect: '> [!note]\n> X\n>\n> Body\n' },
	{ id: 'CO12', does: "↓ from the last line of the page's last callout adds a line below", own: true, md: '> [!note]\n> Body\n>\n> Inner\n', at: { line: 'Inner' }, keys: ['ArrowDown'], expect: '> [!note]\n> Body\n>\n> Inner\n\nX\n' },

	// MARK: Code
	{ id: 'CD12', does: "↓ from the last line of the page's last code block adds a line below", own: true, md: CODE, at: { line: 'code' }, keys: ['ArrowDown'], expect: `${CODE}\nX\n` },
	{ id: 'TB9', does: "↓ from the last row of the page's last table adds a line below", own: true, md: TABLE, at: { line: 'c' }, keys: ['ArrowDown'], expect: `${TABLE}\nX\n` },
	{ id: 'TB2', does: 'Enter in the last row adds a row below', own: true, md: TABLE, at: { line: 'd' }, keys: ['Enter'], expect: `${TABLE}|  | X |\n` },
	{ id: 'TB3', does: 'Shift+Enter in a cell breaks the line', md: TABLE, at: { line: 'c' }, keys: ['Shift+Enter'], expect: '| a | b |\n| - | - |\n| c<br>X | d |\n' },
	{ id: 'TB8', does: 'Esc selects the cell, so typing replaces its text', md: TABLE, at: { line: 'c' }, keys: ['Escape'], expect: '| a | b |\n| - | - |\n| X | d |\n' },
	{ id: 'TB8', does: 'Esc on a selected cell selects its row, and Backspace removes it', md: ROWS, at: { line: 'c' }, keys: ['Escape', 'Escape', 'Backspace'], expect: '| a | b |\n| - | - |\n| eX | f |\n' },
	{ id: 'TB8 I?', does: 'Esc on a selected row selects the table', md: TABLE, at: { line: 'c' }, keys: ['Escape', 'Escape', 'Escape'], selected: 'table' },
	{ id: 'TB8 I?', does: '→ on a selected cell selects the next one, and Backspace clears it', md: TABLE, at: { line: 'c' }, keys: ['Escape', 'ArrowRight', 'Backspace', 'Enter'], expect: '| a | b |\n| - | - |\n| c | X |\n' },
	{ id: 'TB8 I?', does: 'Enter on a selected cell edits it with the caret at its end', md: TABLE, at: { line: 'c' }, keys: ['Escape', 'Enter'], expect: '| a | b |\n| - | - |\n| cX | d |\n' },

	// MARK: Images, dividers, views and page links
	{ id: 'IM1', does: '↓ onto an image selects it', own: true, md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown'], selected: 'image' },
	{ id: 'IM2', does: 'Enter on a selected image keeps it selected', own: true, md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Enter'], selected: 'image' },
	{ id: 'IM3', does: 'Space on a selected image opens it full screen', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Space'], dialog: 'Pic' },
	{ id: 'IM3', does: 'Esc closes an image opened full screen from the keyboard, keeping it selected', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Space', 'Escape'], selected: 'image' },
	{ id: 'IM4', does: '⌘Enter on a selected image opens it full screen', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', `${MOD}+Enter`], dialog: 'Pic' },
	{ id: 'IM7', does: 'Delete at the end of the line above an image selects it', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['Delete'], selected: 'image' },
	{ id: 'IM5', does: 'Backspace on a selected image deletes it', md: 'One\n\n![Pic](pic.png)\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown', 'Backspace'], expect: 'OneX\n\nTwo\n' },
	{ id: 'DV1', does: '↑ from below onto a divider and Backspace deletes it', md: 'One\n\n---\n\nTwo\n', at: { line: 'Two', offset: 0 }, keys: ['ArrowUp', 'Backspace'], expect: 'OneX\n\nTwo\n' },
	{ id: 'DB1', does: '↓ onto a database view selects it', own: true, md: 'One\n\n```kioku.view@1\ndatabase: reading-list\n```\n\nTwo\n', at: { line: 'One' }, keys: ['ArrowDown'], selected: 'view' },
	{ id: 'F5', does: "↓ from a selected divider at the page's end adds a line below", own: true, md: 'One\n\n---\n', at: { line: 'One' }, keys: ['ArrowDown', 'ArrowDown'], expect: 'One\n\n---\n\nX\n' },
	{ id: 'PL2', does: 'Enter on a selected page link opens the page', md: 'One\n\n[[Welcome]]\n', at: { line: 'One' }, keys: ['ArrowDown', 'Escape', 'Enter'], opens: 'Welcome' },
	{ id: 'PL3', does: '⌘Enter on a page link line opens the page', md: 'One\n\n[[Welcome]]\n', at: { line: 'One' }, keys: ['ArrowDown', `${MOD}+Enter`], opens: 'Welcome' },

	// MARK: Title
	{ id: 'TI1', does: 'Enter at the end of the title starts a first line', md: 'One\n', at: { title: 'end' }, keys: ['Enter'], expect: 'X\n\nOne\n' },
	{ id: 'TI5', does: '↓ in the title goes to the first block', md: 'One\n', at: { title: 'end' }, keys: ['ArrowDown'], expect: 'XOne\n' },
	{ id: 'TI5', does: '→ at the end of the title goes to the first block', md: 'One\n', at: { title: 'end' }, keys: ['ArrowRight'], expect: 'XOne\n' },
	{ id: 'TI7 I?', does: 'Backspace on an empty first line goes back to the title', md: 'One\n', at: { title: 'end' }, keys: ['Enter', 'Backspace'], title: 'BlocksX' },
	{ id: 'TI7 I?', does: 'Backspace at the start of the first block goes to the title', md: 'One\n', at: { line: 'One', offset: 0 }, keys: ['Backspace'], title: 'BlocksX' },
	{ id: 'TI8 I?', does: 'Esc in the title keeps what was typed', md: 'One\n', at: { title: 'end' }, keys: ['s', 'Escape'], renamed: 'Blockss' },
	{ id: 'TI2 I?', does: 'Enter in the middle of the title splits it', md: 'One\n', at: { title: 3 }, keys: ['Enter'], renamed: 'Blo', expect: 'Xcks\n\nOne\n' },

	// MARK: Block selection
	{ id: 'SEL2', does: '↓ out of a nested group selects the block after it', md: '- A\n  - B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'ArrowDown'], selected: 'bullet' },
	{ id: 'SEL2', does: '↑ out of a nested group selects its parent', md: '- A\n  - B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'ArrowUp', 'Enter'], expect: '- AX\n  - B\n- C\n' },
	{ id: 'SEL2', does: '↓ out of a nested group and Enter edits the block after', md: '- A\n  - B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'ArrowDown', 'Enter'], expect: '- A\n  - B\n- CX\n' },
	{ id: 'SEL8', does: 'Tab nests the selected blocks', md: '- A\n- B\n- C\n', at: { line: 'B' }, keys: ['Escape', 'Shift+ArrowDown', 'Tab', 'Enter'], expect: '- A\n  - BX\n  - C\n' },
	{ id: 'SEL8', does: 'Shift+Tab lifts the selected blocks', md: '- A\n  - B\n', at: { line: 'B' }, keys: ['Escape', 'Shift+Tab', 'Enter'], expect: '- A\n- BX\n' },
	{ id: 'SEL14', does: '⌘Enter checks the selected to-do', md: '- [ ] Task\n', at: { line: 'Task' }, keys: ['Escape', `${MOD}+Enter`, 'Enter'], expect: '- [x] TaskX\n' },
	{ id: 'B1', does: 'Esc on a block selected in a toggle selects the toggle', md: `${toggle('Tog', 'Child')}\n`, at: { line: 'Tog' }, keys: [`${MOD}+Enter`, 'ArrowDown', 'Escape', 'Escape'], selected: 'toggle' },
	{ id: 'B1', does: 'Esc on a nested block selected selects the block holding it', md: '- A\n  - B\n', at: { line: 'B' }, keys: ['Escape', 'Escape', 'Enter'], expect: '- AX\n  - B\n' },
	{ id: 'B1', does: 'Esc on a block selected in a column selects the row of columns', md: '::::columns\n:::column\nLeft\n:::\n\n:::column\nRight\n:::\n::::\n', at: { line: 'Left' }, keys: ['Escape', 'Escape'], selected: 'columns' },
	{ id: 'B1', does: 'Esc on a block selected in a synced block selects the synced block', md: ':::synced ^s\n\nInner\n\n:::\n', at: { line: 'Inner' }, keys: ['Escape', 'Escape'], selected: 'synced' }
];

// Playwright traces every window open in a worker during each of its tests, screencasting it, so a shared window
// in a worker that runs other suites too slows every case more the longer the worker runs. An option of their own
// gives these cases workers of their own, and a trace without screenshots keeps WebKit from encoding its frames.
test.use({ trace: { mode: 'retain-on-failure', screenshots: false } });

/**
 * One workspace and window per worker, for the cases that leave the title alone, guarded as every test's window is
 * and checked after each case. Every case's page is written before the window opens: a file written while it
 * watches is told by FSEvents, which a busy Mac delivers seconds late, into a later case.
 */
const shared = test.extend<
	{ guarded: undefined },
	{ blocks: { page: Page; workspace: TWorkspace; check: () => void } }
>({
	guarded: [
		async ({ blocks }, provide) => {
			await provide(undefined);
			blocks.check();
		},
		{ auto: true }
	],
	blocks: [
		async ({ browser }, provide, workerInfo) => {
			const workspace = await createWorkspace('basic');
			await workspace.write('pic.png', '');
			for (const [index, item] of CASES.entries()) {
				if (isShared(item)) {
					await workspace.write(`${caseFile(index)}.md`, item.md);
				}
			}
			workspace.commit();
			const context = await browser.newContext({
				...devices['Desktop Safari'],
				baseURL: workerInfo.project.use.baseURL
			});
			const page = await context.newPage();
			const { check } = await guard(page);
			// The cases save their pages in versions, which one the app makes meanwhile would race
			await workspace.saveVersionsByHand(page);
			await workspace.open(page);
			await provide({ page, workspace, check });
			await context.close();
			await workspace.remove();
		},
		{ scope: 'worker' }
	]
});

test.describe('keyboard', () => {
	CASES.forEach((item, index) => {
		const name = `${caseName(item)} [${item.id}]`;
		if (!isShared(item)) {
			test(name, async ({ page, workspace }) => {
				await workspace.write('Blocks.md', item.md);
				await workspace.write('pic.png', '');
				workspace.commit();
				await workspace.open(page);
				await openCase(page, 'Blocks');
				await runCase(page, workspace, 'Blocks', item);
			});
			return;
		}
		shared(name, async ({ blocks: { page, workspace } }) => {
			const file = caseFile(index);
			await openCase(page, file);
			await runCase(page, workspace, file, item);
		});
	});
});

/** Whether a case shares its worker's window: one that renames its page or opens a dialog has its own */
function isShared(item: TCase): boolean {
	return item.title == null && item.renamed == null && item.dialog == null;
}

/** The page of the shared case at `index` */
function caseFile(index: number): string {
	return `Case ${index + 1}`;
}

/** What a case's test is named: whether it holds Notion's behavior, Notion's as inferred, or Kioku's own */
function caseName(item: TCase): string {
	if (item.own === true) {
		return `should differ from Notion on purpose: ${item.does}`;
	}
	if (item.id.endsWith('I?')) {
		return `should match Notion as inferred: ${item.does}`;
	}
	return `should match Notion: ${item.does}`;
}

async function openCase(page: Page, name: string): Promise<void> {
	await sidebar(page).getByRole('treeitem', { name, exact: true }).click();
	await expect(title(page)).toHaveText(name);
	await expect(editor(page)).toBeVisible();
}

async function runCase(
	page: Page,
	workspace: TWorkspace,
	name: string,
	item: TCase
): Promise<void> {
	await placeCaret(page, item.at);
	for (const key of item.keys) {
		await page.keyboard.press(key);
	}
	if (item.selected != null) {
		const selected = editor(page).locator('.kioku-block-selected');
		await expect(selected).toHaveCount(1);
		await expect(selected).toHaveAttribute('data-kind', item.selected);
		// Selected on the page, with nothing open over it
		await expect(page.getByRole('dialog')).toHaveCount(0);
	} else if (item.opens != null) {
		await expect(title(page)).toHaveText(item.opens);
	} else if (item.dialog != null) {
		await expect(page.getByRole('dialog', { name: item.dialog })).toBeVisible();
	} else if (item.renamed != null && item.expect == null) {
		await expect(title(page)).toHaveText(item.renamed);
		await expect(title(page)).not.toBeFocused();
	} else if (item.title != null) {
		await page.keyboard.type('X');
		await expect(title(page)).toHaveText(item.title);
		await expect(title(page)).toBeFocused();
	} else {
		const renamed = item.renamed;
		if (renamed != null) {
			// The rename opens the page again under its new name, with the caret where it was
			await expect.poll(() => workspace.pathOf(renamed)).not.toBeNull();
			await expect(editor(page)).toBeFocused();
		}
		await page.keyboard.type('X');
	}
	// A new title is written as `title:`, and the file follows it, named by Rust
	const renamed = item.renamed;
	const file = async (): Promise<string | null> =>
		renamed == null ? `${name}.md` : workspace.pathOf(renamed);
	const titled = renamed == null ? '' : `---\ntitle: ${renamed}\n---\n`;
	if (item.expect == null && renamed == null) {
		// The file as it started, once a write the keys made would have been answered
		await settled(page);
	}
	await expect
		.poll(async () => {
			const path = await file();
			return path == null ? null : workspace.read(path).catch(() => null);
		})
		.toBe(`${titled}${item.expect ?? item.md}`);
}

function title(page: Page) {
	return page.getByRole('textbox', { name: 'Page title' });
}

/** Puts the caret `offset` characters into the line reading `line`, or into the title */
async function placeCaret(page: Page, at: TCase['at']): Promise<void> {
	if ('title' in at) {
		await title(page).click();
		// The title is one line of text, so End and the arrows from Home place the caret
		await page.keyboard.press('End');
		if (at.title !== 'end') {
			await page.keyboard.press('Home');
			for (let i = 0; i < at.title; i++) {
				await page.keyboard.press('ArrowRight');
			}
		}
		return;
	}
	const line = editor(page)
		.locator('.kk-line, .kk-code-text, td')
		.filter({ hasText: new RegExp(`^${escape(at.line)}$`) })
		.first();
	await line.click();
	// The editor's Home and End go to the line's start and end, then the arrows go along it
	const offset = at.offset ?? 'end';
	await page.keyboard.press(offset === 'end' ? 'End' : 'Home');
	for (let i = 0; offset !== 'end' && i < offset; i++) {
		await page.keyboard.press('ArrowRight');
	}
}

function escape(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
