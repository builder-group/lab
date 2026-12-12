import type { Locator } from '@playwright/test';
import {
	box,
	expect,
	holdCalls,
	openDatabase,
	openRow,
	recordAfterRelease,
	rowTitles,
	settled,
	sidebar,
	tableRow,
	test
} from '../test';

test.describe('databases', () => {
	test('should show or hide a table’s vertical lines and page icons and wrap all its content from its Layout settings, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'reading-list/piranesi.md',
			'---\ntitle: Piranesi\nicon: 📚\nStatus: Done\nAuthor: Susanna Clarke, who also wrote Jonathan Strange and Mr Norrell, a long novel of English magic\nRating: 5\n---\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const yaml = (): Promise<string> => workspace.read('reading-list/database.yaml');
		// By its file, since its title cell reads with its icon
		const row = page.locator('tr[data-row-path="reading-list/piranesi.md"]');
		const icon = row.locator('[data-row-title] .icon-glyph');
		await expect(icon).toHaveCount(1);
		const oneLine = (await box(row)).height;
		const short = page.locator('tr[data-row-path="reading-list/the-dispossessed.md"]');
		const shortHeight = (await box(short)).height;
		const grid = page.getByRole('grid', { name: 'Pages' });
		const layout = async (): Promise<void> => {
			await page.getByRole('button', { name: 'View settings' }).click();
			await page.getByRole('menuitem', { name: /^Layout/ }).click();
		};

		// The three after the tiles, in Notion's order, the lines and icons on and wrapping off by default
		await layout();
		const switches = page.getByRole('switch');
		await expect(switches).toHaveCount(3);
		for (const [i, name] of [
			'Show vertical lines',
			'Show page icon',
			'Wrap all content'
		].entries()) {
			await expect(switches.nth(i)).toHaveAccessibleName(name);
		}
		await expect(page.getByRole('switch', { name: 'Show vertical lines' })).toBeChecked();
		await expect(page.getByRole('switch', { name: 'Show page icon' })).toBeChecked();
		await expect(page.getByRole('switch', { name: 'Wrap all content' })).not.toBeChecked();

		// Off, each is written as `false`, and the table shows it at once
		await page.getByRole('switch', { name: 'Show vertical lines' }).click();
		await expect(grid).toHaveAttribute('data-no-lines', '');
		await page.getByRole('switch', { name: 'Show page icon' }).click();
		await expect(icon).toHaveCount(0);
		await expect
			.poll(yaml)
			.toMatch(/- name: All books\n\s+show_vertical_lines: false\n\s+show_page_icon: false\n/);

		// Wrap all content wraps every column, the long author onto more lines, written `wrap: true`
		await page.getByRole('switch', { name: 'Wrap all content' }).click();
		await expect.poll(async () => (await box(row)).height).toBeGreaterThan(oneLine * 1.5);
		await expect.poll(yaml).toContain('    wrap: true\n');
		// A row of one line keeps its height, so wrapping moves no row that needn't grow
		expect((await box(short)).height).toBe(shortHeight);
		await page.keyboard.press('Escape');

		// A column's menu shows it wrapped, and unwrapping it lists the others, which keep wrapping, and turns Wrap all
		// content off, as Notion's does
		await page
			.getByRole('columnheader', { name: 'Author', exact: true })
			.getByRole('button')
			.click();
		await page.getByRole('button', { name: 'Unwrap content' }).click();
		await expect.poll(yaml).toMatch(/wrap:\n\s+- title\n\s+- Status\n\s+- Rating\n/);
		await expect.poll(async () => (await box(row)).height).toBeLessThan(oneLine * 1.5);
		await layout();
		await expect(page.getByRole('switch', { name: 'Wrap all content' })).not.toBeChecked();

		// On again, the lines and the icon come back and their keys go
		await page.getByRole('switch', { name: 'Show vertical lines' }).click();
		await page.getByRole('switch', { name: 'Show page icon' }).click();
		await expect(grid).not.toHaveAttribute('data-no-lines');
		await expect(icon).toHaveCount(1);
		await expect.poll(yaml).not.toMatch(/show_vertical_lines|show_page_icon/);
	});

	test('should show a database opened again with its rows at once, while its view and rows are read again', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		await expect(tableRow(page, 'Piranesi')).toBeVisible();
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Welcome');
		await settled(page);

		const releaseViews = await holdCalls(page, 'view_queries');
		const releaseRows = await holdCalls(page, 'query_rows');
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(tableRow(page, 'Piranesi')).toBeVisible();
		await expect(page.getByRole('status', { name: 'Loading' })).toHaveCount(0);
		releaseViews();
		releaseRows();
		await expect(tableRow(page, 'The Dispossessed')).toBeVisible();
	});

	test('should open a database pressed in the sidebar with its rows at once, read as the button went down', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).hover();
		await page.mouse.down();
		await settled(page, 0);
		const releaseSchema = await holdCalls(page, 'read_database');
		const releaseViews = await holdCalls(page, 'view_queries');
		const releaseRows = await holdCalls(page, 'query_rows');
		await page.mouse.up();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(tableRow(page, 'Piranesi')).toBeVisible();
		releaseSchema();
		releaseViews();
		releaseRows();
		await expect(tableRow(page, 'The Dispossessed')).toBeVisible();
	});

	test('should show rows, filter by view and sort from a column header', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		// The toolbar in Notion's order, every other option of the view in View settings
		const toolbar = [
			'Filter',
			'Sort',
			'Search in view',
			'View settings',
			'New page in Reading list'
		];
		await expect
			.poll(() =>
				page
					.getByRole('main')
					.getByRole('button')
					.evaluateAll(
						(buttons, names) =>
							buttons
								.map((button) => button.getAttribute('aria-label') ?? '')
								.filter((name) => names.includes(name)),
						toolbar
					)
			)
			.toEqual(toolbar);
		await page.getByRole('button', { name: 'View settings' }).click();
		await expect(
			page.getByRole('menu', { name: 'View settings' }).getByRole('menuitem')
		).toHaveText([/^Layout/, /^Filter/, /^Sort/, /^Group/, /^Properties/]);
		await page.keyboard.press('Escape');
		await expect
			.poll(async () => (await rowTitles(page)).sort())
			.toEqual(['Four Thousand Weeks', 'Piranesi', 'The Dispossessed']);

		// The Finished view filters on Status is Done
		await page.getByRole('button', { name: 'Finished' }).click();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		await expect.poll(() => rowTitles(page)).toEqual(['Piranesi']);
		// The filtered column's header has no filter icon of its own, as Notion's
		await expect(page.getByRole('columnheader', { name: 'Status' }).locator('svg')).toHaveCount(1);

		await page.getByRole('button', { name: 'All books' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Sort', exact: true }).click();
		await page.getByRole('button', { name: 'Sort descending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['Piranesi', 'The Dispossessed', 'Four Thousand Weeks']);
		// As Notion's, the sort shows as its chip under the tabs, not as an arrow in the column's header, whose only
		// icon stays its type's
		await expect(
			page
				.getByRole('toolbar', { name: 'Filters and sorts' })
				.getByRole('button', { name: /Rating/ })
		).toBeVisible();
		await expect(page.getByRole('columnheader', { name: 'Rating' }).locator('svg')).toHaveCount(1);

		// Empty values sort last either way, like Notion
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Sort', exact: true }).click();
		await page.getByRole('button', { name: 'Sort ascending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['The Dispossessed', 'Piranesi', 'Four Thousand Weeks']);

		// Views are saved in database.yaml, so they are versioned and agents can read them
		await expect
			.poll(() => workspace.read('reading-list/database.yaml'))
			.toMatch(/- name: All books\n\s+sort:\n\s+- property: Rating\n\s+direction: ascending/);
	});

	test('should resize a column by dragging its edge and keep the width in the view’s lines', async ({
		page,
		workspace
	}) => {
		const file = 'reading-list/database.yaml';
		const before = await workspace.read(file);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();

		const edge = page.getByRole('separator', { name: 'Resize Author' });
		const width = Number(await edge.getAttribute('aria-valuenow'));
		const drag = async (dx: number): Promise<void> => {
			const at = await box(edge);
			await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
			await page.mouse.down();
			await page.mouse.move(at.x + at.width / 2 + dx, at.y + at.height / 2, { steps: 5 });
			await page.mouse.up();
		};
		const frames = await recordAfterRelease(page.getByRole('columnheader', { name: 'Author' }));
		await drag(60);
		const wider = width + 60;
		await expect(edge).toHaveAttribute('aria-valuenow', String(wider));
		// The view gains the column's line and nothing else changes
		await expect
			.poll(() => workspace.read(file))
			.toBe(
				before.replace(
					'  - name: All books\n',
					`  - name: All books\n    widths:\n      Author: ${wider}\n`
				)
			);
		// The width it was let go at stays from the release on, with no frame of the old one in between
		await settled(page);
		expect(new Set((await frames()).map((at) => at.width))).toEqual(new Set([wider]));

		// The width is the view's: it comes back when the database opens again, and the other view has its own
		await page.reload();
		await expect(page.getByRole('separator', { name: 'Resize Author' })).toHaveAttribute(
			'aria-valuenow',
			String(wider)
		);
		await page.getByRole('button', { name: 'Finished' }).click();
		await expect(page.getByRole('separator', { name: 'Resize Author' })).toHaveAttribute(
			'aria-valuenow',
			String(width)
		);

		// A column stops at Notion's narrowest
		await page.getByRole('button', { name: 'All books' }).click();
		await drag(-400);
		await expect(edge).toHaveAttribute('aria-valuenow', '100');
		await expect.poll(() => workspace.read(file)).toContain('      Author: 100\n');
	});

	test('should reorder columns by dragging a header sideways, with Escape putting it back, as Notion does', async ({
		page,
		workspace
	}) => {
		const file = 'reading-list/database.yaml';
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const headers = page.getByRole('columnheader');
		await expect(headers).toHaveText([/Name/, /Status/, /Author/, /Rating/, /.*/]);
		const centerOf = async (name: string): Promise<{ x: number; y: number }> => {
			const at = await box(page.getByRole('columnheader', { name, exact: true }));
			return { x: at.x + at.width / 2, y: at.y + at.height / 2 };
		};
		const carry = async (name: string, to: { x: number; y: number }): Promise<void> => {
			const from = await centerOf(name);
			await page.mouse.move(from.x, from.y);
			await page.mouse.down();
			await page.mouse.move(to.x, to.y, { steps: 8 });
		};

		// The drop line every drag lands on shows where it goes; Escape puts it back, writing nothing
		const status = await centerOf('Status');
		await carry('Rating', { x: status.x - 20, y: status.y });
		// At Status's left edge, from the header down through the last row, as Notion's
		const line = page.locator('[data-drop-line]');
		await expect
			.poll(async () => {
				const [at, header, last] = [
					await box(line),
					await box(page.getByRole('columnheader', { name: 'Status', exact: true })),
					await box(page.getByRole('row').last())
				];
				return (
					Math.abs(at.x + at.width / 2 - header.x) <= 2 &&
					at.y <= header.y &&
					at.y + at.height >= last.y + last.height
				);
			})
			.toBe(true);
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect(headers).toHaveText([/Name/, /Status/, /Author/, /Rating/, /.*/]);
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// Dropped before Status, the view keeps the order in its columns, which shows from the release on
		const frames = await recordAfterRelease(page.getByRole('columnheader', { name: 'Rating' }));
		await carry('Rating', { x: status.x - 20, y: status.y });
		await page.mouse.up();
		await expect(headers).toHaveText([/Name/, /Rating/, /Status/, /Author/, /.*/]);
		await expect
			.poll(() => workspace.read(file))
			.toMatch(/- name: All books\n {4}columns:\n {6}- Rating\n {6}- Status\n {6}- Author\n/);
		await settled(page);
		const left = (await box(page.getByRole('columnheader', { name: 'Rating' }))).x;
		expect(new Set((await frames()).map((at) => at.x))).toEqual(new Set([left]));
		// The drop's click opens no menu
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('should scroll a wide table sideways with the Name column pinned, its columns cut at the edge without a fade', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 1000, height: 720 });
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Projects' }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		const name = grid.getByRole('columnheader', { name: 'Name' });
		const stage = grid.getByRole('columnheader', { name: 'Stage' });
		await expect(name).toBeVisible();
		const x = async (locator: typeof name): Promise<number> =>
			(await locator.boundingBox())?.x ?? Number.NaN;
		const [nameBefore, stageBefore] = [await x(name), await x(stage)];

		// Columns past the right edge are cut there plainly, as a board's are, Notion's and a native scroll view's
		const rows = grid.locator('[data-slot="table-scroll"]');
		await expect.poll(() => rows.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
		expect(await rows.evaluate((el) => getComputedStyle(el).webkitMaskImage)).toBe('none');
		await grid.hover();
		await page.mouse.wheel(300, 0);
		await expect.poll(() => x(stage)).toBeLessThan(stageBefore - 100);
		expect(await x(name)).toBe(nameBefore);
		await expect(grid).toHaveAttribute('data-scrolled', '');
		// At the end Add a property reads and can be clicked
		await rows.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
		expect(await x(name)).toBe(nameBefore);
		await grid.getByRole('button', { name: 'Add a property' }).click();
		await expect(page.getByRole('textbox', { name: 'New property name' })).toBeVisible();
	});

	test('should freeze the columns up to one from its menu, in the view, and drop a dragged column beside them, as Notion’s Freeze', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 1000, height: 720 });
		await playground.open(page);
		await openDatabase(page, 'Projects');
		const grid = page.getByRole('grid', { name: 'Pages' });
		const header = (name: string): Locator => grid.getByRole('columnheader', { name, exact: true });
		const x = async (locator: Locator): Promise<number> => Math.round((await box(locator)).x);
		const yaml = (): Promise<string> => playground.read('projects/database.yaml');
		const before = await yaml();
		const choose = async (column: string, item: 'Freeze' | 'Unfreeze'): Promise<void> => {
			await header(column).getByRole('button').click();
			const menu = page.getByRole('dialog').filter({ hasText: 'Insert right' });
			await menu.getByRole('button', { name: item, exact: true }).click();
			await expect(menu).toBeHidden();
		};
		const scroll = (left: number): Promise<void> =>
			grid.locator('[data-slot="table-scroll"]').evaluate((element, to) => {
				element.scrollLeft = to;
			}, left);
		await expect(header('Name')).toBeVisible();
		const names = (await grid.getByRole('columnheader').allInnerTexts()).map((t) => t.trim());
		const [, first = '', second = '', third = ''] = names;
		const firstRow = grid.locator('tr[data-row-path]').first();

		// Name and the next column stay, in the rows as in the header, with Unfreeze on the last of them
		await choose(first, 'Freeze');
		await expect.poll(yaml).toContain('    frozen_columns: 2\n');
		const [nameAt, firstAt, secondAt] = [
			await x(header('Name')),
			await x(header(first)),
			await x(header(second))
		];
		await scroll(120);
		await expect.poll(() => x(header(second))).toBe(secondAt - 120);
		expect([await x(header('Name')), await x(header(first))]).toEqual([nameAt, firstAt]);
		expect(await x(firstRow.locator('td').nth(1))).toBe(firstAt);

		// A column dropped over the frozen ones' edge lands beside them, where its line shows
		const at = await box(header(third));
		await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
		await page.mouse.down();
		await page.mouse.move(secondAt - 6, at.y + 8, { steps: 8 });
		const line = await box(page.locator('[data-drop-line]'));
		expect(Math.abs(line.x + line.width / 2 - secondAt)).toBeLessThanOrEqual(2);
		await page.keyboard.press('Escape');
		await page.mouse.up();

		// In a window with too little room beside them, only Name stays
		await page.setViewportSize({ width: 400, height: 720 });
		await scroll(0);
		const narrow = await x(header(first));
		await scroll(60);
		await expect.poll(() => x(header(first))).toBe(narrow - 60);
		expect(await x(header('Name'))).toBe(await x(firstRow.locator('td').first()));
		await page.setViewportSize({ width: 1000, height: 720 });

		// Unfrozen, Name stays alone, as without a Freeze; Name's own Unfreeze lets go of it too
		await scroll(0);
		await choose(first, 'Unfreeze');
		await expect.poll(yaml).toBe(before);
		await choose('Name', 'Unfreeze');
		await expect.poll(yaml).toContain('    frozen_columns: 0\n');
		await scroll(60);
		await expect.poll(() => x(header('Name'))).toBe(nameAt - 60);
	});

	test('should draw one shadow down the frozen columns’ edge, from the header to the last row, while the rows scroll under them, as Notion does', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 1000, height: 720 });
		await playground.open(page);
		await openDatabase(page, 'Projects');
		// The rows' sideways scroll bar takes room under them, as macOS's do with a mouse or when always shown
		await page.addStyleTag({
			content:
				'[data-slot="table-scroll"] { scrollbar-width: auto; scrollbar-color: auto; } [data-slot="table-scroll"]::-webkit-scrollbar { height: 15px; }'
		});
		const grid = page.getByRole('grid', { name: 'Pages' });
		const name = grid.getByRole('columnheader', { name: 'Name', exact: true });
		await expect(name).toBeVisible();
		// What draws a shadow in the table, its header and rows
		const shadows = (): Promise<{ top: number; bottom: number; right: number }[]> =>
			grid.locator('xpath=..').evaluate((table) =>
				[...table.querySelectorAll('*')]
					.filter(
						(element) =>
							getComputedStyle(element).boxShadow !== 'none' &&
							element.checkVisibility({ opacityProperty: true })
					)
					.map((element) => {
						const { top, bottom, right } = element.getBoundingClientRect();
						return { top, bottom, right };
					})
			);
		await expect.poll(shadows).toEqual([]);

		await grid.locator('[data-slot="table-scroll"]').evaluate((element) => {
			element.scrollLeft = 200;
		});
		await expect.poll(async () => (await shadows()).length).toBe(1);
		const [edge] = await shadows();
		const head = await box(name);
		const last = await box(grid.getByRole('row').last());
		expect(edge?.top).toBeLessThanOrEqual(head.y);
		// It ends with the last row, above the scroll bar
		expect(Math.abs((edge?.bottom ?? 0) - (last.y + last.height))).toBeLessThan(1);
		// One straight line: the frozen cells end at it, in the header and the rows alike, and draw no line of their own
		const ends = await grid.evaluate((table) =>
			[...table.querySelectorAll('tr')].flatMap((tr) => {
				const cell = [...tr.querySelectorAll(':scope > .sticky')].at(-1);
				if (cell == null) {
					return [];
				}
				const style = getComputedStyle(cell);
				const hasLine =
					style.borderRightWidth !== '0px' && style.borderRightColor !== 'rgba(0, 0, 0, 0)';
				return [{ right: cell.getBoundingClientRect().right, hasLine }];
			})
		);
		expect(ends.length).toBeGreaterThan(1);
		for (const end of ends) {
			expect(Math.abs(end.right - (edge?.right ?? 0))).toBeLessThan(0.5);
			expect(end.hasLine).toBe(false);
		}
	});

	test('should keep each header over its column however a wide table scrolls sideways: focus, the wheel or the keys', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 1000, height: 720 });
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Projects' }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		const rows = grid.locator('[data-slot="table-scroll"]');
		await expect.poll(() => rows.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
		// The headers whose left edge isn't their column's in the first row, by the cells that row draws
		const misplaced = (): Promise<string[]> =>
			grid.evaluate((table) => {
				const row = table.querySelector('[data-slot="table-scroll"] tr[data-row-path]');
				return [...table.querySelectorAll('thead th')].flatMap((th, i) => {
					const td = row?.querySelector(`[data-cell$=":${String(i)}"]`);
					const left = (element: Element): number => element.getBoundingClientRect().left;
					return td != null && Math.abs(left(th) - left(td)) > 0.5 ? [th.textContent] : [];
				});
			});
		const scrolled = (): Promise<number> => rows.evaluate((el) => el.scrollLeft);
		await expect.poll(misplaced).toEqual([]);

		// Tab into a header out of view, at the end: the rows come along with it
		const add = grid.getByRole('button', { name: 'Add a property' });
		await grid.getByRole('columnheader', { name: 'Name' }).getByRole('button').focus();
		for (let i = 0; i < 20 && !(await add.evaluate((el) => el === document.activeElement)); i++) {
			await page.keyboard.press('Tab');
		}
		await expect(add).toBeFocused();
		await expect(add).toBeInViewport();
		await expect.poll(scrolled).toBeGreaterThan(0);
		await expect.poll(misplaced).toEqual([]);

		// The wheel over the rows back to the start
		await rows.hover();
		await page.mouse.wheel(-2000, 0);
		await expect.poll(scrolled).toBe(0);
		await expect.poll(misplaced).toEqual([]);

		// The keys move the selected cell to the last column and back
		await grid.focus();
		await page.keyboard.press('ArrowDown');
		for (let i = 0; i < 10; i++) {
			await page.keyboard.press('ArrowRight');
		}
		await expect.poll(scrolled).toBeGreaterThan(0);
		await expect.poll(misplaced).toEqual([]);
		for (let i = 0; i < 10; i++) {
			await page.keyboard.press('ArrowLeft');
		}
		await expect.poll(scrolled).toBe(0);
		await expect.poll(misplaced).toEqual([]);
	});

	test('should run a full-page database’s table to the window’s edge, as Notion’s, with its toolbar in the column @visual', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 1440, height: 800 });
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Projects' }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		await expect(grid.getByRole('columnheader', { name: 'Name' })).toBeVisible();
		const [table, toolbar, title] = await Promise.all([
			grid.locator('[data-slot="table-scroll"]').boundingBox(),
			page.getByRole('button', { name: 'Add a view' }).boundingBox(),
			page.getByRole('heading', { name: 'Projects' }).boundingBox()
		]);
		// The table starts with the title and ends near the window's edge, past the toolbar's column
		expect(Math.abs((table?.x ?? 0) - (title?.x ?? 0))).toBeLessThan(40);
		expect((table?.x ?? 0) + (table?.width ?? 0)).toBeGreaterThan(1440 - 20);
		expect((toolbar?.x ?? 0) + (toolbar?.width ?? 0)).toBeLessThan(1440 - 100);
	});

	test('should fit the Projects columns at a 1280px window without scrolling', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 1280, height: 720 });
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Projects' }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		await expect(grid.getByRole('columnheader')).toHaveText([
			'Name',
			'Stage',
			'Category',
			'Hours',
			'Revenue',
			'Link',
			''
		]);
		const rows = grid.locator('[data-slot="table-scroll"]');
		await expect.poll(() => rows.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
		// A link shows its site, the whole address on hover
		const link = grid.getByRole('row').filter({ hasText: 'Newsletter' }).getByText('example.com');
		await expect(link).toHaveText('example.com');
		await link.hover();
		await expect(page.getByText('https://example.com/newsletter')).toBeVisible();
	});

	test('should show an empty table as its header and New page in its first row, which keeps the columns’ lines, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'shelf/database.yaml',
			'title: Shelf\nproperties:\n  - name: Status\n    type: select\n  - name: Notes\n    type: text\nviews:\n  - name: Table\n    columns: [Status, Notes]\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf', exact: true }).click();
		const grid = page.getByRole('grid', { name: 'Pages' });
		for (const name of ['Name', 'Status', 'Notes']) {
			await expect(grid.getByRole('columnheader', { name, exact: true })).toBeVisible();
		}
		expect(await rowTitles(page)).toEqual([]);
		await expect(page.getByText(/No pages match/)).toHaveCount(0);

		// New page is the table's first row, the header's row aside; the blank rows after it, which carry the lines on,
		// are no rows to a screen reader
		const add = grid.getByRole('button', { name: 'New page', exact: true });
		await expect(grid.getByRole('row')).toHaveCount(2);
		await expect(
			grid.getByRole('row').nth(1).getByRole('button', { name: 'New page' })
		).toBeVisible();
		// Each column's line goes on through it, and a press anywhere on the row adds one in its place, its name typed there
		const cells = grid.getByRole('row').nth(1).locator('td');
		await expect(cells).toHaveCount(4);
		for (const cell of (await cells.all()).slice(0, 3)) {
			await expect(cell).toHaveCSS('border-right-width', '1px');
		}
		await cells.nth(2).click();
		await page.keyboard.type('Dune');
		await page.keyboard.press('Enter');
		await expect.poll(() => rowTitles(page)).toEqual(['Dune']);
		await expect.poll(() => workspace.exists('shelf/dune.md')).toBe(true);
		// With a row, New page is a row under the rows, out of the grid
		await expect(add).toHaveCount(0);
		await expect(
			page.getByRole('main').getByRole('button', { name: 'New page', exact: true })
		).toBeVisible();
	});

	test('should draw New page as a row under the rows, its icon and words in line with theirs', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await openDatabase(page, 'Reading list');
		const row = tableRow(page, 'Piranesi');
		const add = page.getByRole('main').getByRole('button', { name: 'New page', exact: true });

		const wordsLeft = (text: Locator): Promise<number> =>
			text.evaluate((el) => {
				const range = document.createRange();
				const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
				while (words.nextNode()?.textContent?.trim() === '');
				range.selectNodeContents(words.currentNode);
				return range.getBoundingClientRect().left;
			});
		const center = ({ x, width }: { x: number; width: number }): number => x + width / 2;
		const icon = center(await box(row.locator('[data-row-title] svg')));
		expect(Math.abs(center(await box(add.locator('svg'))) - icon)).toBeLessThanOrEqual(1);
		const name = await wordsLeft(row.locator('[data-row-title]'));
		expect(Math.abs((await wordsLeft(add)) - name)).toBeLessThanOrEqual(1);
		// As tall, but for the line under a row
		expect(Math.abs((await box(add)).height - (await box(row)).height)).toBeLessThanOrEqual(1);
	});

	test('should keep a row added with New page at the table’s end, where it was typed, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		const before = await rowTitles(page);

		// Its title sorts first, but the view has no sort, so it stays last
		await page.getByRole('main').getByRole('button', { name: 'New page', exact: true }).click();
		await page.keyboard.type('A new book');
		await page.keyboard.press('Enter');
		await expect.poll(() => rowTitles(page)).toEqual([...before, 'A new book']);

		// And there when the table is read again from its files, as the row made last, with no order written
		expect(await workspace.read('reading-list/database.yaml')).not.toContain('order:');
		await sidebar(page).getByRole('treeitem', { name: 'Welcome' }).click();
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect.poll(() => rowTitles(page)).toEqual([...before, 'A new book']);
	});

	test('should list a row written outside Kioku after the older rows, not by its title, as Notion lists rows in the order they were made', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect.poll(() => rowTitles(page)).toHaveLength(3);
		const before = await rowTitles(page);

		// Its title sorts first, but it was made last
		await workspace.write('reading-list/a-field-guide.md', '---\ntitle: A field guide\n---\n');
		await expect.poll(() => rowTitles(page)).toEqual([...before, 'A field guide']);
	});

	test('should give two options of a property different colors', async ({ page, playground }) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Projects' }).click();
		const newsletter = page.getByRole('row').filter({ hasText: 'Newsletter' });
		// A chip's tint is a layer over the row's surface, so its fill is the color and the image together
		const fill = (name: string): Promise<string> =>
			newsletter.getByText(name, { exact: true }).evaluate((label) => {
				const style = getComputedStyle(label.closest('[data-slot="badge"]') ?? label);
				return `${style.backgroundColor} ${style.backgroundImage}`;
			});
		const [writing, money] = [await fill('Writing'), await fill('Money')];
		expect(writing).not.toBe(money);
		// In dark too, where brown, orange and yellow once looked the same
		await page.emulateMedia({ colorScheme: 'dark' });
		await expect(page.locator('html')).toHaveClass(/dark/);
		expect(await fill('Writing')).not.toBe(await fill('Money'));
	});
});

test.describe('frontmatter', () => {
	// Comments, an order of its own, quotes, a block list and a key no property names, which every edit keeps
	const DISPOSSESSED =
		'---\ntitle: The Dispossessed\n# Picked up at the station\nRating: 4 # out of 5\nAuthor: "Ursula K. Le Guin"\nTags:\n  - Fiction # the genre\n  - Space\nStatus: Reading # since May\nsource: notion\n---\n\nThe ansible chapter is the one to reread.\n';
	const ROW = 'reading-list/the-dispossessed.md';

	test("should write a cell and a page property into the row's frontmatter, keeping its comments", async ({
		page,
		workspace
	}) => {
		await workspace.write(ROW, DISPOSSESSED);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();

		const row = page.getByRole('row').filter({ hasText: 'The Dispossessed' });
		await row.locator('[data-property="Author"]').click();
		await page.keyboard.press('Meta+a');
		await page.keyboard.type('Le Guin');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(ROW)).toContain('Author: "Le Guin"\n');
		const comments = [
			'# Picked up at the station\n',
			'# out of 5\n',
			'# the genre\n',
			'# since May\n'
		];
		for (const comment of comments) {
			expect(await workspace.read(ROW)).toContain(comment);
		}

		// The row's page writes its properties the same way
		await openRow(page, 'The Dispossessed');
		// It opens in a side peek beside the table, like Notion's
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveText('The Dispossessed');
		await peek.locator('[data-property="Rating"]').click();
		await page.keyboard.press('Meta+a');
		await page.keyboard.type('5');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read(ROW)).toContain('Rating: 5 # out of 5\n');
		for (const comment of comments) {
			expect(await workspace.read(ROW)).toContain(comment);
		}
		await expect(peek.locator('[data-property="Rating"]')).toContainText('5');
	});
});
