import { expect, test, type Locator, type Page } from '@playwright/test';
import { invoke } from '../e2e/support/calls';
import {
	benchWorkspace,
	frameGaps,
	report,
	settle,
	timeInput,
	valueOf,
	type TScenario
} from './support';
import { ARCHIVE, BENCH_PAGES, BOOK_BLOCKS, CONTACTS, TASKS, VERSIONS } from './workspace';

/*
 * `pnpm bench`: what a person waits for on a workspace the size of a real life planner, from the input event to the
 * frame that shows its result, see `timeInput`. One window goes through the scenarios in order, as a person's session
 * does, on a fresh copy of tests/bench/workspace.ts's workspace. Each scenario runs several times and reports the
 * median, or for a scroll the 95th percentile of its frames. It prints a table and fails on a scenario over budget.
 *
 * Budgets, from what feels instant, see docs/testing.md: 100 ms for a click's result, 50 ms for a menu, a popup or ⌘K's
 * results, 16 ms, one frame at 60 Hz, for a key and 17 for each frame of a scroll, and 300 ms for opening something
 * big, such as a database or a long page.
 */

const RUNS = 5;

/** `KIOKU_BENCH_ONLY=database,menus` runs only those parts, by the names in the test below, to try a fix quickly */
// eslint-disable-next-line turbo/no-undeclared-env-vars
const ONLY = process.env['KIOKU_BENCH_ONLY']?.split(',');

const BUDGET = {
	click: 100,
	open: 300,
	menu: 50,
	key: 16,
	frame: 17,
	startup: 1000
};

const scenarios: TScenario[] = [];

function record(name: string, budget: number, runs: number[], measure?: 'p95'): void {
	const scenario: TScenario = { name, budget, runs, ...(measure == null ? {} : { measure }) };
	scenarios.push(scenario);
	console.log(`${name}: ${String(valueOf(scenario))} ms, budget ${String(budget)}`);
}

// MARK: - What the window shows, read in the window once per frame

/** The tab's pane as shown, without the tabs kept mounted and hidden under it */
const PANE = `document.querySelector('main [data-tab-pane] > :not([aria-hidden="true"])')`;

/** The page titled `title` shows with its text, from its first blocks, as the editor makes them all at once */
function pageShown(title: string, root = PANE): string {
	return `() => {
		const pane = ${root};
		const title = pane?.querySelector('[role="textbox"][aria-label="Page title"]');
		return title?.textContent === ${JSON.stringify(title)} &&
			pane.querySelector('[aria-label="Page text"]') != null;
	}`;
}

/** The database `name` shows its table with rows */
function tableShown(name: string): string {
	return `() => {
		const pane = ${PANE};
		const title = pane?.querySelector('[aria-label="Database title"]');
		const text = title instanceof HTMLInputElement || title instanceof HTMLTextAreaElement ? title.value : title?.textContent;
		return text === ${JSON.stringify(name)} &&
			pane.querySelectorAll('[role="grid"][aria-label="Pages"] [data-row-title]').length > 10;
	}`;
}

/** A popup whose role and name are `role` and `name` shows */
function popupShown(role: string, name: string, hasOption = true): string {
	return `() => {
		const popup = document.querySelector('[role=${JSON.stringify(role)}][aria-label=${JSON.stringify(name)}]');
		return popup != null && popup.getClientRects().length > 0 &&
			(${String(hasOption)} === false || popup.querySelector('[role="option"], [role="menuitem"]') != null);
	}`;
}

/** The view's count of pages, such as "12 of 2000 pages" */
function pageCount(page: Page): Promise<string | null> {
	return page
		.locator('main [role="status"][aria-label$="pages"]')
		.first()
		.getAttribute('aria-label');
}

function sidebar(page: Page): Locator {
	return page.getByRole('navigation', { name: 'Sidebar' });
}

function treeItem(page: Page, name: string): Locator {
	return sidebar(page).getByRole('treeitem', { name, exact: true }).first();
}

async function firstRowTitle(page: Page): Promise<string> {
	return page
		.getByRole('grid', { name: 'Pages' })
		.locator('[data-row-title]')
		.first()
		.innerText()
		.then((text) => text.trim());
}

/** Opens a page from the sidebar outside the timing, to leave the one a scenario opens */
async function openElsewhere(page: Page, title: string): Promise<void> {
	await treeItem(page, title).click();
	await expect(page.getByRole('textbox', { name: 'Page title' }).first()).toBeVisible();
	await settle(page);
}

test('time the day-to-day actions on a big workspace', async ({ page }) => {
	test.setTimeout(30 * 60_000);
	const workspace = benchWorkspace();
	try {
		// Opening builds the index once per workspace, which the app does once, outside the timings
		await invoke('open_workspace', { path: workspace.root });
		await invoke('search', { rootPath: workspace.root, text: 'warm', limit: 1 });
		await page.goto(`/?workspace=${encodeURIComponent(workspace.root)}`);
		await expect(sidebar(page)).toBeVisible();
		await settle(page);

		const parts: [string, () => Promise<void>][] = [
			['pages', () => openPages(page)],
			['tabs', () => switchTabs(page)],
			['database', () => database(page)],
			['big-database', () => bigDatabases(page)],
			['search', () => search(page)],
			['typing', () => typing(page)],
			['menus', () => menus(page)],
			['rows', () => rows(page)],
			['inline', () => inlineDatabase(page)],
			['history', () => history(page)],
			['startup', () => startup(page, workspace.root)],
			// Last, since a version may start git's gc in the background, as after `git commit`
			['versions', () => versions(page)]
		];
		for (const [name, run] of parts) {
			if (ONLY == null || ONLY.includes(name)) {
				await run();
			}
		}
	} finally {
		console.log(
			`\nkioku bench, about 16,700 pages and ${String(VERSIONS)} versions:\n${report(scenarios)}\n`
		);
		workspace.remove();
	}
	for (const scenario of scenarios) {
		expect.soft(valueOf(scenario), scenario.name).toBeLessThanOrEqual(scenario.budget);
	}
});

// MARK: - Scenarios

/** A page from the sidebar, the first time and again; a short note and a long journal page */
async function openPages(page: Page): Promise<void> {
	const notes = Array.from({ length: RUNS }, (_, n) => BENCH_PAGES.note(n));
	const open = async (title: string): Promise<number> => {
		const took = await timeInput(page, () => treeItem(page, title).click(), pageShown(title));
		await settle(page);
		return took;
	};
	const cold: number[] = [];
	for (const title of notes) {
		cold.push(await open(title));
	}
	const warm: number[] = [];
	for (const title of notes) {
		warm.push(await open(title));
	}
	record('Open a note from the sidebar, first time', BUDGET.click, cold);
	record('Open a note from the sidebar, again', BUDGET.click, warm);

	// The long page, from another one each time, so it opens anew rather than as a tab kept
	const long: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		await openElsewhere(page, BENCH_PAGES.note(run));
		long.push(await open(BENCH_PAGES.book));
	}
	record(`Open a ${blocks(BOOK_BLOCKS)}-block page from the sidebar`, BUDGET.open, long);
}

/** A count as the scenarios' names write it, such as 2,000 */
function blocks(count: number): string {
	return count.toLocaleString('en-US');
}

/** Two open tabs, back and forth */
async function switchTabs(page: Page): Promise<void> {
	const [first, second] = [BENCH_PAGES.note(0), BENCH_PAGES.journal(1)];
	await openElsewhere(page, first);
	await treeItem(page, second).click({ modifiers: ['Meta'] });
	const tabs = page.getByRole('tablist', { name: 'Tabs', exact: true });
	await expect(tabs.getByRole('tab', { name: second })).toBeVisible();
	await settle(page);
	const runs: number[] = [];
	for (let run = 0; run < RUNS * 2; run++) {
		const title = run % 2 === 0 ? second : first;
		runs.push(
			await timeInput(page, () => tabs.getByRole('tab', { name: title }).click(), pageShown(title))
		);
		await settle(page);
	}
	record('Switch between two open tabs', BUDGET.click, runs);
	// Back to one tab
	await tabs.getByRole('tab', { name: second }).click();
	await page.keyboard.press('Meta+w');
	await expect(tabs.getByRole('tab')).toHaveCount(1);
	await settle(page);
}

/** The 2,000-row database: open as a table and a board, scroll, drop a row, filter and sort */
async function database(page: Page): Promise<void> {
	const tasks = {
		name: BENCH_PAGES.tasks,
		rows: TASKS,
		filter: ['Status', 'Done'],
		sort: 'Due'
	} as const;
	await openTable(page, tasks);
	await scrollTable(page, tasks);

	// A board: the view's tab, then back to the table
	const view = (name: string): Locator =>
		page.getByRole('main').getByRole('button', { name, exact: true });
	const board: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		board.push(
			await timeInput(
				page,
				() => view('By status').click(),
				`() => (${PANE})?.querySelectorAll('[data-board-card]').length > 10`
			)
		);
		await settle(page);
		await view('All tasks').click();
		await expect(page.getByRole('grid', { name: 'Pages' })).toBeVisible();
		await settle(page);
	}
	record(`Show the ${blocks(TASKS)}-row database as a board`, BUDGET.open, board);

	// A row dropped at the top: from the release to the frame that shows it there
	const grid = page.getByRole('grid', { name: 'Pages' });
	const titles = grid.locator('[data-row-title]');
	const handle = page.getByRole('button', { name: 'Drag to move, click to open menu' });
	const drop: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		const dragged = titles.nth(3);
		const title = (await dragged.innerText()).trim();
		await dragged.hover();
		await expect(handle).toBeVisible();
		const from = await handle.boundingBox();
		const to = await titles.first().boundingBox();
		if (from == null || to == null) {
			throw new Error('The rows to drag aren’t shown');
		}
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(from.x + 40, to.y + 2, { steps: 8 });
		await expect(page.locator('[data-drop-line]')).toBeVisible();
		drop.push(
			await timeInput(
				page,
				() => page.mouse.up(),
				// The first row of the table, not of the faded copy the pointer carries
				`() => [...(${PANE}?.querySelectorAll('[role="grid"][aria-label="Pages"] [data-row-title]') ?? [])]
					.find((title) => title.closest('[aria-hidden="true"]') == null)
					?.textContent?.trim() === ${JSON.stringify(title)}`
			)
		);
		await settle(page);
	}
	record(`Drop a row in the ${blocks(TASKS)}-row table`, BUDGET.click, drop);

	await filterTable(page, tasks);
	await sortTable(page, tasks);
}

/** The 1,000-row and the 10,000-row database: open, and the biggest scrolled, filtered and sorted */
async function bigDatabases(page: Page): Promise<void> {
	await openTable(page, { name: BENCH_PAGES.contacts, rows: CONTACTS });
	const archive = {
		name: BENCH_PAGES.archive,
		rows: ARCHIVE,
		filter: ['Status', 'Read'],
		sort: 'Added'
	} as const;
	await openTable(page, archive);
	await scrollTable(page, archive);
	await filterTable(page, archive);
	await sortTable(page, archive);
}

interface TTable {
	name: string;
	rows: number;
	/** The property a filter is on and the option each run checks or clears */
	filter?: readonly [string, string];
	/** The date property sorted by */
	sort?: string;
}

/** The database from the sidebar, as a table, from another page each time */
async function openTable(page: Page, table: TTable): Promise<void> {
	const open: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		await openElsewhere(page, BENCH_PAGES.note(run));
		open.push(
			await timeInput(page, () => treeItem(page, table.name).click(), tableShown(table.name))
		);
		await settle(page);
	}
	record(`Open the ${blocks(table.rows)}-row database as a table`, BUDGET.open, open);
}

/** Scrolling the table shown, a screen's worth of rows a second */
async function scrollTable(page: Page, table: TTable): Promise<void> {
	const scroll = await frameGaps(
		page,
		`(frame) => {
			const grid = document.querySelector('[role="grid"][aria-label="Pages"]');
			let box = grid?.parentElement;
			while (box != null && !(getComputedStyle(box).overflowY === 'auto' && box.scrollHeight > box.clientHeight)) {
				box = box.parentElement;
			}
			if (box == null) { return false; }
			box.scrollTop += 40;
			return frame < 120;
		}`
	);
	record(`Scroll the ${blocks(table.rows)}-row table, each frame`, BUDGET.frame, scroll, 'p95');
	await settle(page);
}

/** A filter on the table shown: each run checks or clears one option */
async function filterTable(page: Page, table: TTable): Promise<void> {
	const [property, option] = table.filter ?? [];
	if (property == null || option == null) {
		return;
	}
	await page.getByRole('button', { name: 'Filter', exact: true }).click();
	await page.getByRole('option', { name: property }).click();
	const checkbox = page.getByRole('checkbox', { name: option, exact: true });
	await expect(checkbox).toBeVisible();
	await settle(page);
	const filter: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		const count = await pageCount(page);
		filter.push(
			await timeInput(
				page,
				() => checkbox.click(),
				`() => {
					const count = [...document.querySelectorAll('[role="status"]')]
						.map((element) => element.getAttribute('aria-label'))
						.find((label) => label?.endsWith('pages'));
					return count != null && count !== ${JSON.stringify(count)};
				}`
			)
		);
		await settle(page);
	}
	record(`Change a filter of the ${blocks(table.rows)}-row table`, BUDGET.click, filter);
	await page.keyboard.press('Escape');
	await settle(page);
}

/** Sorting the table shown by a date, each run the other way */
async function sortTable(page: Page, table: TTable): Promise<void> {
	if (table.sort == null) {
		return;
	}
	const sort: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		const before = await firstRowTitle(page);
		await page.getByRole('columnheader', { name: table.sort }).getByRole('button').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Sort', exact: true }).click();
		const order = run % 2 === 0 ? 'Sort descending' : 'Sort ascending';
		const button = page.getByRole('button', { name: order });
		await expect(button).toBeVisible();
		sort.push(
			await timeInput(
				page,
				() => button.click(),
				`() => {
					const first = ${PANE}?.querySelector('[role="grid"][aria-label="Pages"] [data-row-title]');
					return first != null && first.textContent?.trim() !== ${JSON.stringify(before)};
				}`
			)
		);
		await settle(page);
	}
	record(`Sort the ${blocks(table.rows)}-row table`, BUDGET.click, sort);
}

/**
 * ⌘K's first result for a page's name: its last key, from the key to the frame whose first page is the one named, the
 * keys before typed outside the timing
 */
async function search(page: Page): Promise<void> {
	const palette = page.getByRole('dialog', { name: 'Search' });
	const field = palette.getByRole('textbox', { name: 'Search pages or type a command' });
	const runs: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		await page.keyboard.press('Meta+k');
		await expect(field).toBeFocused();
		// Notes are named "… note 0123"; the first three digits list ten of them
		const stem = `note 01${String(run)}`;
		await page.keyboard.type(stem);
		await expect(
			palette.getByRole('group', { name: 'Pages' }).getByRole('option').first()
		).toContainText(stem);
		await settle(page);
		const first = await palette
			.getByRole('group', { name: 'Pages' })
			.getByRole('option')
			.first()
			.innerText();
		// A last digit whose note isn't the first already
		const digit = ['7', '3'].find((d) => !first.includes(`${stem}${d}`)) ?? '7';
		runs.push(
			await timeInput(
				page,
				() => page.keyboard.type(digit),
				`() => document.querySelector('[role="dialog"][aria-label="Search"] [role="group"][aria-label="Pages"] [role="option"]')
					?.textContent?.includes(${JSON.stringify(`${stem}${digit}`)}) === true`
			)
		);
		await page.keyboard.press('Escape');
		await expect(palette).toBeHidden();
		await settle(page);
	}
	record('Type the last key of a name in ⌘K, to its page first', BUDGET.menu, runs);
}

/** Keys in a long page and in a table cell, at a fast typist's pace */
async function typing(page: Page): Promise<void> {
	await openElsewhere(page, BENCH_PAGES.book);
	const text = page.getByRole('textbox', { name: 'Page text' });
	const paragraph = text.locator(':scope > .kk-block[data-kind="text"]').nth(750);
	await paragraph.scrollIntoViewIfNeeded();
	await paragraph.click();
	await page.keyboard.press('End');
	await settle(page);
	const keys: number[] = [];
	for (const key of 'and the soil') {
		const length = await text.evaluate((element) => element.textContent?.length ?? 0);
		keys.push(
			await timeInput(
				page,
				() => page.keyboard.type(key),
				`() => document.querySelector('[aria-label="Page text"]')?.textContent?.length > ${String(length)}`
			)
		);
	}
	record(`Type a key in a ${blocks(BOOK_BLOCKS)}-block page`, BUDGET.key, keys);
	await settle(page, 1000);

	// A table cell's text
	await treeItem(page, BENCH_PAGES.tasks).click();
	const grid = page.getByRole('grid', { name: 'Pages' });
	await expect(grid).toBeVisible();
	const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
	const notes = grid.getByRole('row').nth(2).locator('td').nth(headers.indexOf('Notes'));
	await notes.click();
	// A click edits the cell, in a field over it
	const field = page.getByRole('dialog').getByRole('textbox', { name: 'Notes' });
	await expect(field).toBeFocused();
	await page.keyboard.press('End');
	await settle(page);
	const cell: number[] = [];
	for (const key of ' today') {
		const length = await field.evaluate((element) =>
			element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
				? element.value.length
				: (element.textContent?.length ?? 0)
		);
		cell.push(
			await timeInput(
				page,
				() => page.keyboard.type(key),
				`() => {
					const element = document.activeElement;
					const value = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement
						? element.value : element?.textContent ?? '';
					return value.length > ${String(length)};
				}`
			)
		);
	}
	record('Type a key in a table cell', BUDGET.key, cell);
	await page.keyboard.press('Escape');
	await settle(page, 1000);
}

/** The `/` menu, ⌘K, a property's picker and a block's ⋯ */
async function menus(page: Page): Promise<void> {
	const repeat = async (
		open: () => Promise<void>,
		shown: string,
		close: () => Promise<void>
	): Promise<number[]> => {
		const runs: number[] = [];
		for (let run = 0; run < RUNS; run++) {
			runs.push(await timeInput(page, open, shown));
			await close();
			await settle(page);
		}
		return runs;
	};

	// A property's picker, in the table: Priority's options
	const grid = page.getByRole('grid', { name: 'Pages' });
	const headers = (await page.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
	const priority = grid.getByRole('row').nth(3).locator('td').nth(headers.indexOf('Priority'));
	record(
		'Open a select property’s picker',
		BUDGET.menu,
		await repeat(
			() => priority.click(),
			`() => [...document.querySelectorAll('[role="listbox"]')].some((list) => list.querySelector('[role="option"]') != null)`,
			() => page.keyboard.press('Escape')
		)
	);

	// ⌘K and its recent pages, then the results of a word
	await openElsewhere(page, BENCH_PAGES.journal(1));
	record(
		'Open ⌘K',
		BUDGET.menu,
		await repeat(
			() => page.keyboard.press('Meta+k'),
			popupShown('dialog', 'Search'),
			() => page.keyboard.press('Escape')
		)
	);

	// The `/` menu on a new line
	const text = page.getByRole('textbox', { name: 'Page text' });
	const paragraph = text.locator(':scope > .kk-block[data-kind="text"]').nth(40);
	await paragraph.scrollIntoViewIfNeeded();
	await paragraph.click();
	await page.keyboard.press('End');
	await page.keyboard.press('Enter');
	await settle(page);
	record(
		'Open the / menu',
		BUDGET.menu,
		await repeat(
			() => page.keyboard.type('/'),
			`() => [...document.querySelectorAll('[role="listbox"]')].some((list) => list.querySelector('[role="option"]') != null)`,
			async () => {
				await page.keyboard.press('Escape');
				await page.keyboard.press('Backspace');
			}
		)
	);

	// A block's ⋯, from its handle
	const block = text.locator(':scope > .kk-block[data-kind="text"]').nth(30);
	const handle = page.getByRole('button', { name: 'Drag to move, click for block actions' });
	const runs: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		// The handle shows on hover, after the pointer moved, outside the timing
		await expect(async () => {
			await page.mouse.move(0, 0);
			await block.hover();
			await expect(handle).toBeVisible({ timeout: 1000 });
		}).toPass();
		runs.push(await timeInput(page, () => handle.click(), popupShown('listbox', 'Block actions')));
		await page.keyboard.press('Escape');
		await settle(page);
	}
	record('Open a block’s ⋯ menu', BUDGET.menu, runs);
}

/** A row in the side peek, and a new row */
async function rows(page: Page): Promise<void> {
	await treeItem(page, BENCH_PAGES.tasks).click();
	const grid = page.getByRole('grid', { name: 'Pages' });
	await expect(grid).toBeVisible();
	await settle(page);
	const peek: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		const row = grid.getByRole('row').nth(2 + run);
		// The title's own words, without the Open beside it
		const title = (await row.locator('[data-row-title]').innerText()).split('\n')[0]?.trim() ?? '';
		await row.hover();
		const open = row.getByRole('button', { name: 'Open', exact: true });
		await expect(open).toBeVisible();
		peek.push(
			await timeInput(
				page,
				() => open.click(),
				pageShown(title, `document.querySelector('[aria-label="Side peek"]')`)
			)
		);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('complementary', { name: 'Side peek' })).toBeHidden();
		await settle(page);
	}
	record('Open a row in the side peek', BUDGET.click, peek);

	const created: number[] = [];
	for (let run = 0; run < 3; run++) {
		const label = await pageCount(page);
		created.push(
			await timeInput(
				page,
				() =>
					page
						.getByRole('button', { name: `New page in ${BENCH_PAGES.tasks}`, exact: true })
						.click(),
				`() => {
					const count = [...document.querySelectorAll('[role="status"]')]
						.map((element) => element.getAttribute('aria-label'))
						.find((text) => text?.endsWith('pages'));
					return count != null && count !== ${JSON.stringify(label)};
				}`
			)
		);
		await page.keyboard.press('Escape');
		await settle(page, 1000);
	}
	record('Create a row with New', BUDGET.click, created);
}

/** Database - Inline from the / menu in a note, to the new database's title taking the caret over its table */
async function inlineDatabase(page: Page): Promise<void> {
	const made: number[] = [];
	for (let run = 0; run < RUNS; run++) {
		await openElsewhere(page, BENCH_PAGES.note(run));
		const text = page.getByRole('textbox', { name: 'Page text' });
		await text.locator(':scope > .kk-block[data-kind="text"]').last().click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		await expect(menu.getByRole('option').first()).toHaveAccessibleName('Database - Inline');
		await settle(page);
		made.push(
			await timeInput(
				page,
				() => page.keyboard.press('Enter'),
				`() => document.activeElement?.closest('[aria-label="Database title"]') != null &&
					document.querySelector('main .kioku-view-block [role="grid"]') != null`
			)
		);
		await page.keyboard.press('Escape');
		await settle(page, 1000);
	}
	record('Make a database with Database - Inline', BUDGET.click, made);
}

/** A journal page's history in its panel, and each of its last versions opened in place, to its changes drawn */
async function history(page: Page): Promise<void> {
	await openElsewhere(page, BENCH_PAGES.journal(1));
	await page.getByRole('button', { name: 'Page actions' }).click();
	await page.getByRole('menuitem', { name: 'Version history' }).click();
	const rows = page
		.getByRole('complementary', { name: 'Page panel' })
		.getByRole('list', { name: 'Page history' })
		.locator('[data-tree-row]');
	await expect(rows.nth(RUNS)).toBeVisible();
	await settle(page);
	const opened: number[] = [];
	// The first row is the page as it is now
	for (let run = 1; run <= RUNS; run++) {
		opened.push(
			await timeInput(
				page,
				() => rows.nth(run).click(),
				`() => document.querySelector('main [role="group"][aria-label="Change"]') != null`
			)
		);
		await page.keyboard.press('Escape');
		await expect(page.getByRole('main').getByRole('group', { name: 'Change' })).toHaveCount(0);
		await settle(page);
	}
	record("Open a version from a page's history", BUDGET.open, opened);
}

/** A version saved of a typed note, from Save version to Changes empty */
async function versions(page: Page): Promise<void> {
	const changes = sidebar(page).getByRole('tree', { name: 'Changed files' });
	const saved: number[] = [];
	for (let run = 0; run < 3; run++) {
		await openElsewhere(page, BENCH_PAGES.note(run));
		const text = page.getByRole('textbox', { name: 'Page text' });
		await text.click();
		await page.keyboard.press('Meta+ArrowDown');
		await page.keyboard.type(' Saved.');
		await settle(page, 1000);
		await page.keyboard.press('Meta+Shift+g');
		await expect(changes.getByRole('treeitem').first()).toBeVisible();
		await settle(page);
		saved.push(
			await timeInput(
				page,
				() => sidebar(page).getByRole('button', { name: 'Save version' }).click(),
				`() => document.querySelector('[role="tree"][aria-label="Changed files"] [role="treeitem"]') == null`
			)
		);
		await settle(page);
		await sidebar(page)
			.getByRole('tablist', { name: 'Sidebar tabs' })
			.getByRole('tab', { name: 'Pages' })
			.click();
	}
	record('Save a version of a typed page', BUDGET.click, saved);
}

/** A launch of the window on the workspace, to its last page drawn */
async function startup(page: Page, root: string): Promise<void> {
	await openElsewhere(page, BENCH_PAGES.note(0));
	const title = BENCH_PAGES.note(0);
	// From the start of the navigation, `performance.now()`'s zero, to the end of the frame showing the page, watched
	// from the document's start
	await page.addInitScript((source) => {
		const shown = (0, eval)(`(${source})`) as () => boolean;
		const tick = (): void => {
			if (shown()) {
				const channel = new MessageChannel();
				channel.port1.onmessage = () => {
					(window as unknown as { kiokuStartup: number }).kiokuStartup = performance.now();
				};
				channel.port2.postMessage(null);
			} else {
				requestAnimationFrame(tick);
			}
		};
		requestAnimationFrame(tick);
	}, pageShown(title));
	const runs: number[] = [];
	for (let run = 0; run < 3; run++) {
		await page.goto(`/?workspace=${encodeURIComponent(root)}`);
		const took = await page.waitForFunction(
			() => (window as unknown as { kiokuStartup?: number }).kiokuStartup,
			null,
			{ timeout: 60_000 }
		);
		runs.push(Math.round((await took.jsonValue()) ?? Number.NaN));
		await settle(page);
	}
	record('Start the window to its last page drawn', BUDGET.startup, runs);
}
