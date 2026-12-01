import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { editor, expect, settled, sidebar, test, toggle, type TWorkspace } from './test';

test.describe('blocks', () => {
	test('should show the dashboard embedded views with their rows', async ({ page, playground }) => {
		await page.clock.setFixedTime(new Date('2026-10-14T12:00:00'));
		const before = await playground.read('LifeOS.md');
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'LifeOS' }).click();

		const pillars = page.getByRole('region', { name: 'Pillars · Active' });
		await expect(pillars.getByText('Health', { exact: true })).toBeVisible();
		const week = page.getByRole('region', { name: 'Daily · This week' });
		await expect(week.getByLabel('7 pages', { exact: true })).toBeVisible();
		await expect(page.getByRole('region', { name: 'Notes · Inbox' })).toContainText(
			'Stretching routine'
		);
		await expect(editor(page).locator('.kioku-callout')).toContainText(
			'Pillars, pipelines and vaults'
		);

		// The embed's name is its heading, and ↗ opens its database
		await expect(pillars.getByRole('textbox', { name: 'Database title' })).toHaveValue('Pillars');
		await pillars.hover();
		await pillars.getByRole('button', { name: 'Open Pillars' }).click();
		await expect(page.getByRole('heading', { name: 'Pillars' })).toBeVisible();
		expect(await playground.read('LifeOS.md')).toBe(before);
	});

	test('should scroll a wide imported database sideways in an embed and say why a view fails', async ({
		page,
		workspace
	}) => {
		// Like an imported Notion database: many columns, names with `*`, `/`, `(` and emoji, a folder with `&`
		const names = [
			'*Body / Status',
			'*Focus Score (Abs)',
			'🔥 Streak',
			'Learning (Reading, ..)',
			...Array.from({ length: 16 }, (_, i) => `Habit ${i + 1}`),
			'Say "hi"'
		];
		const yaml = [
			'properties:',
			...names.map((name) => `  - name: ${JSON.stringify(name)}\n    type: text`)
		].join('\n');
		await fs.mkdir(path.join(workspace.root, 'Plans & Reviews/Daily Tracking'), {
			recursive: true
		});
		await workspace.write('Plans & Reviews/Daily Tracking/database.yaml', `${yaml}\n`);
		await workspace.write(
			'Plans & Reviews/Daily Tracking/Monday.md',
			`---\n"*Body / Status": Rested\n"🔥 Streak": "12"\n---\n`
		);
		await workspace.write(
			'Dashboard.md',
			[
				'## ⚡ Tracking',
				'',
				'```kioku-view',
				'database: "Plans & Reviews/Daily Tracking"',
				'```',
				'',
				'- Inside a list',
				'',
				'  ```kioku-view',
				'  database: "Plans & Reviews/Daily Tracking"',
				'  sort:',
				'    - property: Habit 3',
				'      order: descending',
				'  ```',
				''
			].join('\n')
		);
		workspace.commit();
		// The index fails the second view's query
		await page.route('**/invoke/query_rows', (route) =>
			route.request().postData()?.includes('Habit 3') === true
				? route.fulfill({ status: 500, json: { error: 'no such column' } })
				: route.continue()
		);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Dashboard' }).click();

		const views = page.getByRole('region', { name: 'Daily Tracking · All' });
		const first = views.first();
		const header = first.getByRole('columnheader', { name: '*Focus Score (Abs)' });
		await expect(header).toBeVisible();
		expect((await header.boundingBox())?.width).toBeGreaterThan(100);
		await expect(first.getByText('Rested', { exact: true })).toBeVisible();
		// Every column is there, the ones past the page's column a sideways scroll away, like Notion's inline tables
		const last = first.getByRole('columnheader', { name: 'Say "hi"' });
		await expect(last).not.toBeInViewport();
		const table = first.locator('[data-slot="table-scroll"]');
		await table.evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
		await expect(last).toBeInViewport();
		// The view in the list item says why in its place
		await expect(views.nth(1).getByRole('alert')).toContainText(
			"Couldn't show these pages: no such column"
		);
	});

	test('should show images copied next to a page', async ({ page, workspace }) => {
		// A 1×1 PNG, in a folder named like the page, as the Notion importer copies attachments
		const png = Buffer.from(
			'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
			'base64'
		);
		await fs.mkdir(path.join(workspace.root, 'Trip & Notes'), { recursive: true });
		await fs.writeFile(path.join(workspace.root, 'Trip & Notes/photo 1.png'), png);
		const text = 'Before\n\n![photo](Trip%20%26%20Notes/photo%201.png)\n\nAfter\n';
		await workspace.write('Trip & Notes.md', text);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Trip & Notes' }).click();

		const image = editor(page).locator('img').first();
		await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
		expect(await workspace.read('Trip & Notes.md')).toBe(text);
	});

	test('should turn an image into a video at once when its link is a video file', async ({
		page,
		workspace
	}) => {
		await workspace.write('Media.md', 'Before\n\n![]()\n\nAfter\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Media' }).click();
		const image = editor(page).locator('.kk-block[data-kind="image"]');
		await image.getByRole('button', { name: 'Add an image' }).click();
		const popover = page.getByRole('dialog', { name: 'Add an image' });
		await popover.getByRole('tab', { name: 'Link' }).click();
		await popover.getByPlaceholder('Paste the image link…').fill('Media/clip.mp4');
		await page.keyboard.press('Enter');

		await expect(editor(page).locator('.kk-block[data-kind="video"] video')).toHaveCount(1);
		await expect(image).toHaveCount(0);
		await expect
			.poll(() => workspace.read('Media.md'))
			.toBe('Before\n\n![](Media/clip.mp4)\n\nAfter\n');
	});

	test('should write an embed’s view and filter back into its block', async ({
		page,
		playground
	}) => {
		// No fixed clock: the editor's change events are debounced by the time
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'LifeOS' }).click();
		// The page that opened first may show the same embed until LifeOS replaces it
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('LifeOS');
		const inbox = editor(page).getByRole('region', { name: 'Notes · Inbox' });
		await expect(inbox).toBeVisible();
		// A view above still loading its first rows grows when they come and moves Inbox down the page, so a press
		// and its release could land on different elements
		await expect(editor(page).getByText('Loading pages…')).toHaveCount(0);
		await inbox.getByRole('button', { name: 'All', exact: true }).click();
		await expect(page.getByRole('region', { name: 'Notes · All' })).toBeVisible();
		await expect
			.poll(() => playground.read('LifeOS.md'))
			.toContain('## Inbox\n\n```kioku-view\ndatabase: Notes\n```\n');
		// Every other block stays as written
		expect(await playground.read('LifeOS.md')).toContain(
			'> [!note] Pillars, pipelines and vaults\n> Everything links up to a pillar.\n\n## Pillars'
		);
	});

	test('should keep a page scrolled down while the views above load', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'LifeOS' }).click();
		const inbox = editor(page).getByRole('region', { name: 'Notes · Inbox' });
		await inbox.scrollIntoViewIfNeeded();
		await expect(editor(page).getByText('Loading pages…')).toHaveCount(0);
		await expect(inbox).toBeInViewport();
	});

	test('should show an embed with the database page’s toolbar and switch its view', async ({
		page,
		workspace
	}) => {
		await workspace.write('Books.md', 'Shelf:\n\n```kioku-view\ndatabase: Reading list\n```\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All' });
		// Shown without hovering, like the database's own page
		await expect(embed.getByRole('button', { name: 'Filter' })).toBeVisible();
		await expect(embed.getByRole('button', { name: 'Sort' })).toBeVisible();
		await expect(embed.getByRole('button', { name: 'New page in Reading list' })).toBeVisible();
		await expect(embed.getByLabel('3 pages')).toBeVisible();

		await embed.getByRole('button', { name: 'Finished' }).click();
		await expect.poll(() => workspace.read('Books.md')).toContain('view: Finished');
		await expect(page.getByRole('region', { name: 'Reading list · Finished' })).toBeVisible();
	});

	test('should switch an embed’s own tabs and write a change into the shown tab only', async ({
		page,
		workspace
	}) => {
		const block = [
			'```kioku-view',
			'database: Reading list',
			'tabs:',
			'  - name: Finished',
			'    view: Finished',
			'  - name: Reading now',
			'    filter:',
			'      - property: Status',
			'        is: Reading',
			'```'
		].join('\n');
		await workspace.write('Books.md', `Shelf:\n\n${block}\n`);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const finished = page.getByRole('region', { name: 'Reading list · Finished' });
		await expect(finished.getByText('Piranesi')).toBeVisible();
		// The block's own tabs, not the database's saved views
		await expect(finished.getByRole('button', { name: 'All books' })).toHaveCount(0);

		await finished.getByRole('button', { name: 'Reading now' }).click();
		const reading = page.getByRole('region', { name: 'Reading list · Reading now' });
		await expect(reading.getByText('The Dispossessed')).toBeVisible();
		await expect(reading.getByText('Piranesi')).toHaveCount(0);
		// The shown tab is the device's, never the file's
		expect(await workspace.read('Books.md')).toBe(`Shelf:\n\n${block}\n`);

		await reading.hover();
		await reading.getByRole('button', { name: 'Properties' }).click();
		await page.getByRole('button', { name: 'Hide Author' }).click();
		const hidden = block.replace(/```$/, '    columns: [Status, Rating]\n```');
		await expect.poll(() => workspace.read('Books.md')).toBe(`Shelf:\n\n${hidden}\n`);
	});

	test('should list the page’s headings in a table of contents as they change', async ({
		page,
		workspace
	}) => {
		const text =
			'# Plan\n\n```kioku-contents\n```\n\n## Beds\n\nSoil\n\n:::toggle Paths {level=2}\nGravel\n:::\n';
		await workspace.write('Allotment.md', text);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Allotment' }).click();
		const contents = page.getByRole('navigation', { name: 'Table of contents' });
		await expect(contents.getByRole('button')).toHaveText(['Plan', 'Beds', 'Paths']);

		await editor(page).getByText('Soil').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('### Water');
		await expect(contents.getByRole('button')).toHaveText(['Plan', 'Beds', 'Water', 'Paths']);
		await contents.getByRole('button', { name: 'Paths' }).click();
		await expect(editor(page).locator('[data-kind="toggle"]')).toBeInViewport();

		// The / menu makes one
		await editor(page).locator('[data-kind="heading"]', { hasText: 'Water' }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/table of');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Allotment.md'))
			.toContain('### Water\n\n```kioku-contents\n```\n');
		await expect(page.getByRole('navigation', { name: 'Table of contents' })).toHaveCount(2);
	});

	test('should show a view’s first 10 rows in a page, load as many more and keep its load limit in the block', async ({
		page,
		playground
	}) => {
		await playground.write('Days.md', 'Every day:\n\n```kioku-view\ndatabase: Daily\n```\n');
		playground.commit();
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Days' }).click();
		const days = page.getByRole('region', { name: 'Daily · All' });
		const shownRows = days.locator('[data-row-title]');
		await expect(shownRows).toHaveCount(10);

		await days.getByRole('button', { name: 'Load more' }).click();
		await expect(shownRows).toHaveCount(20);

		// Notion's "Show on first load" beside Load more
		await days.getByRole('button', { name: 'Load limit' }).click();
		await page.getByRole('menuitemradio', { name: '25 pages' }).click();
		await expect
			.poll(() => playground.read('Days.md'))
			.toBe('Every day:\n\n```kioku-view\ndatabase: Daily\nlimit: 25\n```\n');
		await expect(shownRows).toHaveCount(25);
	});

	test('should keep a view’s sticky header within its table, leaving with its last row', async ({
		page,
		playground
	}) => {
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n\n');
		await playground.write(
			'Days.md',
			`Every day:\n\n\`\`\`kioku-view\ndatabase: Daily\n\`\`\`\n\n${lines}\n`
		);
		playground.commit();
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Days' }).click();
		const days = page.getByRole('region', { name: 'Daily · All' });
		const lastRow = days
			.getByRole('row')
			.filter({ has: page.locator('[data-row-title]') })
			.last();
		await expect(days.locator('[data-row-title]')).toHaveCount(10);

		// The last row's top just under the top of the page's scrolling area, where the header sticks
		await lastRow.evaluate((row) => {
			const scroller = row.closest('[data-page-scroll]');
			if (scroller != null) {
				const top = scroller.getBoundingClientRect().top;
				scroller.scrollBy(0, row.getBoundingClientRect().top - top - 8);
			}
		});
		const rowTop = await lastRow.evaluate((row) => row.getBoundingClientRect().top);
		const header = await days.getByRole('columnheader', { name: 'Name' }).boundingBox();
		expect((header?.y ?? 0) + (header?.height ?? 0)).toBeLessThanOrEqual(rowTop + 1);
	});

	test('should keep a view’s toolbar in a narrow column, its settings in one menu and New as +', async ({
		page,
		workspace
	}) => {
		const view =
			'```kioku-view\ndatabase: Reading list\nfilter:\n  - property: Status\n    is: Done\n```';
		await workspace.write(
			'Shelf.md',
			`::::columns\n:::column\n${view}\n:::\n\n:::column\nMiddle\n:::\n\n:::column\nRight\n:::\n::::\n`
		);
		workspace.commit();
		await page.setViewportSize({ width: 1280, height: 800 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All books' });
		await expect(embed.getByText('Piranesi')).toBeVisible();

		// Nothing in the toolbar reaches past the column the view sits in; the table's header scrolls inside it
		await embed.hover();
		const column = editor(page).locator('.kk-column').first();
		const columnRight = await column.evaluate((element) => element.getBoundingClientRect().right);
		for (const button of await embed.locator('button:not([role="grid"] button)').all()) {
			const box = await button.boundingBox();
			if (box != null && box.width > 0) {
				expect(box.x + box.width).toBeLessThanOrEqual(columnRight + 1);
			}
		}
		await expect(embed.getByRole('button', { name: 'Filter', exact: true })).toHaveCount(0);
		await expect(embed.getByRole('button', { name: 'New page in Reading list' })).toBeVisible();
		await expect(embed.getByRole('button', { name: 'Choose a template' })).toHaveCount(0);

		// Filter in View settings shows the view's filter as chips, as its icon does in a wider view
		await expect(embed.getByRole('toolbar', { name: 'Filters and sorts' })).toHaveCount(0);
		await embed.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Filter/ }).click();
		await expect(embed.getByRole('group', { name: 'Status is Done' })).toBeVisible();
	});

	test('should name a view by its tab in a narrow column and show its rows’ icons, as Notion does', async ({
		page,
		workspace
	}) => {
		const view = (name: string): string =>
			`\`\`\`kioku-view\ndatabase: Reading list\nview: ${name}\ntype: list\n\`\`\``;
		await workspace.write(
			'Focus.md',
			`::::columns\n:::column\n${view('Finished')}\n:::\n\n:::column\n${view('All books')}\n:::\n\n:::column\nRight\n:::\n::::\n`
		);
		const book = await workspace.read('Reading list/Piranesi.md');
		await workspace.write('Reading list/Piranesi.md', book.replace('---\n', '---\nicon: 📗\n'));
		workspace.commit();
		await page.setViewportSize({ width: 1280, height: 800 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Focus' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · Finished' });
		// A list's row shows its own icon, as Notion's do
		await expect(embed.getByRole('link', { name: 'Piranesi' })).toContainText('📗');

		// The view's name shows whole, under the database's name, and ↗ opens the database
		const tab = embed.getByRole('button', { name: /^Finished/ });
		await expect(tab).toBeVisible();
		await expect
			.poll(() =>
				tab
					.getByText('Finished', { exact: true })
					.evaluate((text) => text.scrollWidth <= text.clientWidth)
			)
			.toBe(true);
		await expect(embed.getByRole('textbox', { name: 'Database title' })).toHaveValue(
			'Reading list'
		);
		await embed.hover();
		await embed.getByRole('button', { name: 'Open Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	});

	test('should give a view’s name its room in a narrow column, the count and a lone tab going first', async ({
		page,
		workspace
	}) => {
		// A database with one view, whose tab names nothing its name doesn't
		await workspace.write(
			'Packing for trips/database.yaml',
			'properties:\n  - name: Country\n    type: text\nviews:\n  - name: All\n'
		);
		await workspace.write('Packing for trips/Rome.md', '---\nCountry: Italy\n---\n');
		const view = '```kioku-view\ndatabase: Packing for trips\n```';
		await workspace.write(
			'Shelf.md',
			`::::columns\n:::column\n${view}\n:::\n\n:::column\nRight\n:::\n::::\n`
		);
		workspace.commit();
		await page.setViewportSize({ width: 1280, height: 800 });
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const embed = page.getByRole('region', { name: 'Packing for trips · All' });
		await expect(embed.getByText('Rome')).toBeVisible();

		const name = embed.getByRole('textbox', { name: 'Database title' });
		await expect(name).toHaveValue('Packing for trips');
		await expect
			.poll(() =>
				name.evaluate((field) => (field as HTMLInputElement).scrollWidth <= field.clientWidth)
			)
			.toBe(true);
		await expect(embed.getByLabel(/^\d+ pages?$/)).toHaveCount(0);
		await expect(embed.getByRole('button', { name: /^All/ })).toHaveCount(0);

		// The layout the tab switched is in View settings, as in Notion's
		await embed.hover();
		await embed.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Layout/ }).click();
		await page.getByRole('menuitemradio', { name: 'List' }).click();
		await expect.poll(() => workspace.read('Shelf.md')).toContain('type: list');
	});

	test('should keep a view’s filter and sort chips hidden in a page until its Filter or Sort is clicked', async ({
		page,
		workspace
	}) => {
		const block =
			'```kioku-view\ndatabase: Reading list\nfilter:\n  - property: Status\n    is: Done\nsort:\n  - property: Rating\n    order: descending\n```';
		await workspace.write('Books.md', `Shelf:\n\n${block}\n`);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All books' });
		await expect(embed.getByLabel('1 page', { exact: true })).toBeVisible();
		await expect(embed.getByRole('toolbar', { name: 'Filters and sorts' })).toHaveCount(0);

		await embed.hover();
		await embed.getByRole('button', { name: 'Sort', exact: true }).click();
		await expect(embed.getByRole('group', { name: 'Status is Done' })).toBeVisible();
		await expect(
			embed
				.getByRole('toolbar', { name: 'Filters and sorts' })
				.getByRole('button', { name: /^Rating/ })
		).toBeVisible();

		// The database's own page shows its view's chips at once
		await embed.getByRole('button', { name: 'Open Reading list' }).click();
		await page.getByRole('button', { name: 'Finished' }).click();
		await expect(page.getByRole('group', { name: 'Status is Done' })).toBeVisible();
	});

	test('should group an embed and choose its columns from its own toolbar', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Books.md',
			'Shelf:\n\n```kioku-view\ndatabase: Reading list\nview: All books\ncolumns: [Status, Author]\n```\n'
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All books' });
		await expect(embed.getByRole('columnheader', { name: 'Author' })).toBeVisible();
		await expect(embed.getByRole('columnheader', { name: 'Rating' })).toBeHidden();

		await embed.hover();
		await embed.getByRole('button', { name: 'Group' }).click();
		await page.getByRole('combobox', { name: 'Group by' }).click();
		await page.getByRole('option', { name: 'Status' }).click();
		await expect
			.poll(() => workspace.read('Books.md'))
			.toContain(
				'columns: [Status, Author]\ngroup_by:\n  property: Status\n  hide_empty: true\n```'
			);
		await page.keyboard.press('Escape');
		await expect(embed.getByRole('button', { name: /^Reading\s*1$/ })).toBeVisible();

		await embed.hover();
		await embed.getByRole('button', { name: 'Properties' }).click();
		await page.getByRole('button', { name: 'Hide Author' }).click();
		await expect.poll(() => workspace.read('Books.md')).toContain('columns: [Status]\n');
		await expect(embed.getByRole('columnheader', { name: 'Author' })).toBeHidden();
	});

	test('should start a new row from a template chosen next to New', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Daily', exact: true }).first().click();
		await page.getByRole('button', { name: 'Choose a template' }).click();
		await expect(page.getByRole('menuitem', { name: /^Today/ })).toContainText('Default');
		await page.getByRole('menuitem', { name: /^Today/ }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('');
		await expect
			.poll(() => playground.read('Daily/Untitled.md'))
			.toMatch(/^---\nArchived: false\n---\n## Plan\n\n- \[ \] Three priorities\n/);
	});

	test('should number a list from the number it is written with', async ({ page, workspace }) => {
		await workspace.write('Lists.md', '1. One\n2. Two\n\nBetween\n\n3. Three\n4. Four\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Lists' }).click();

		await expect(editor(page).locator('.kk-block[data-kind="numbered"]')).toHaveCount(4);
		for (const [index, number] of [1, 2, 3, 4].entries()) {
			expect(await showsNumber(page, index, number), `item ${index + 1} shows ${number}.`).toBe(
				true
			);
		}
	});

	test('should insert callouts and toggles and read them back', async ({ page, workspace }) => {
		await workspace.write('Notes.md', 'Intro\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Notes' }).click();
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/toggle');
		await expect(page.getByText('Toggle list', { exact: true })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('Details');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Hidden text');
		await expect
			.poll(() => workspace.read('Notes.md'))
			.toBe(`Intro\n\n${toggle('Details', 'Hidden text')}\n`);

		await workspace.write('Notes.md', `Intro\n\n${toggle('Details', 'Hidden text')}\n\nEnd\n`);
		workspace.commit();
		await page.reload();
		await sidebar(page).getByRole('treeitem', { name: 'Notes' }).click();
		await editor(page).getByText('End', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/callout');
		await expect(page.getByText('Callout', { exact: true })).toBeVisible();
		await page.keyboard.press('Enter');
		await page.keyboard.type('Water at dawn');
		await expect
			.poll(() => workspace.read('Notes.md'))
			.toBe(`Intro\n\n${toggle('Details', 'Hidden text')}\n\nEnd\n\n> [!note]\n> Water at dawn\n`);

		// Read back: open or closed is the UI's alone. The editor keeps the new toggle open on this device, as
		// Notion does.
		const before = await workspace.read('Notes.md');
		await page.reload();
		await sidebar(page).getByRole('treeitem', { name: 'Notes' }).click();
		await expect(editor(page).locator('.kioku-callout')).toContainText('Water at dawn');
		await expect(editor(page).getByText('Hidden text')).toBeVisible();
		await editor(page).getByRole('button', { name: 'Close toggle' }).click();
		await expect(editor(page).getByText('Hidden text')).toBeHidden();
		await editor(page).getByRole('button', { name: 'Open toggle' }).click();
		await expect(editor(page).getByText('Hidden text')).toBeVisible();
		await settled(page);
		expect(await workspace.read('Notes.md')).toBe(before);
	});

	test('should follow wikilinks and link pages from a [[ search', async ({ page, workspace }) => {
		await workspace.write('Links.md', 'See [[Garden plan]] for beds.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();
		await editor(page).getByRole('link', { name: 'Garden plan' }).click();
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveValue('Garden plan');

		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();
		await editor(page).getByText('for beds.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Also [[Welc');
		const search = page.getByRole('listbox', { name: 'Link to page' });
		await expect(search.getByRole('option', { name: 'Welcome' })).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(search).toBeHidden();
		await expect
			.poll(() => workspace.read('Links.md'))
			.toBe('See [[Garden plan]] for beds. Also [[Welcome]] \n');
	});

	test('should offer a database in the [[ search, as Notion does, and link it by its name', async ({
		page,
		workspace
	}) => {
		await workspace.write('Links.md', 'Read\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();
		await editor(page).getByText('Read').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' [[Readi');
		const search = page.getByRole('listbox', { name: 'Link to page' });
		await expect(search.getByRole('option', { name: 'Reading list' })).toBeVisible();
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read('Links.md')).toBe('Read [[Reading list]] \n');
		await editor(page).getByRole('link', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	});

	test('should show a link to a database with its icon, or with none, never the page glyph, and no second emoji', async ({
		page,
		workspace
	}) => {
		// Each database has a page beside its folder that introduces it, as a Notion import's do; Notes has no icon
		await workspace.write('Books.md', 'What I read.\n');
		await workspace.write('Books/database.yaml', 'kioku: database@1\nicon: "📚"\nproperties: []\n');
		await workspace.write('Notes.md', 'Loose notes.\n');
		await workspace.write('Notes/database.yaml', 'kioku: database@1\nproperties: []\n');
		await workspace.write(
			'Links.md',
			'[[Notes|Jottings]]\n\n[[Books|Library]]\n\n[[Garden plan]]\n\n[[Welcome|👋 Welcome]]\n\n[[Welcome|🌱 Start here]]\n\n⭕ [[Welcome|Today]]\n\nSee [[Welcome|the welcome]]\n'
		);
		await workspace.write(
			'Welcome.md',
			`---\nicon: 👋\n---\n${await workspace.read('Welcome.md')}`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();

		const icon = (name: string) =>
			editor(page).getByRole('link', { name }).locator('.kioku-wikilink-icon');
		await expect(icon('Library')).toHaveText('📚');
		await expect(icon('Jottings')).toBeHidden();
		// A page without an icon keeps Notion's page glyph
		await expect(icon('Garden plan').locator('svg')).toBeVisible();
		// A link whose text brings an emoji, in its label or right before it, shows no second one, as Notion's
		// "⭕ Today" doesn't
		await expect(icon('👋 Welcome')).toBeHidden();
		await expect(icon('🌱 Start here')).toBeHidden();
		await expect(icon('Today')).toBeHidden();
		await expect(icon('the welcome')).toHaveText('👋');
	});

	test('should keep every other block byte-identical when one paragraph changes', async ({
		page,
		workspace
	}) => {
		const original = [
			'---',
			'Status:   Draft   # set by an agent',
			'---',
			'Intro with *stars* and __underscores__.',
			'',
			'* star item',
			'* another',
			'',
			'| a | b |',
			'|---|---|',
			'| 1 | 2 |',
			'',
			'<div align="center">html</div>',
			'',
			'```kioku-view',
			'database: Reading list',
			'```',
			'',
			'Edit me here.',
			'',
			''
		].join('\n');
		await workspace.write('Mixed.md', original);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Mixed' }).click();
		await editor(page).getByText('Edit me here.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' Done');
		await expect
			.poll(() => workspace.read('Mixed.md'))
			.toBe(original.replace('Edit me here.', 'Edit me here. Done'));
	});
});

test.describe('block chrome', () => {
	/** Opens a page written with `text`, as the person's own */
	async function openPage(page: Page, workspace: TWorkspace, text: string): Promise<void> {
		await workspace.write('Blocks.md', text);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Blocks' }).click();
		await expect(editor(page)).toBeVisible();
	}

	function handle(page: Page): Locator {
		return page.getByRole('button', { name: 'Drag to move, click for block actions' });
	}

	test('should line the handle up with a box block’s top and center it on a table’s header row, as Notion does [H1]', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'Intro\n\n```js\nconst answer = 42;\n```\n\n> [!tip]\n> A callout\n\n| A | B |\n| - | - |\n| a | b |\n'
		);
		const code = editor(page).locator('.kioku-code');
		await code.getByText('answer').hover();
		await expect(handle(page)).toBeVisible();
		expect(Math.abs((await box(handle(page))).y - (await box(code)).y)).toBeLessThanOrEqual(2);

		const callout = editor(page).locator('.kioku-callout');
		await callout.getByText('A callout').hover();
		await expect
			.poll(async () => Math.abs((await box(handle(page))).y - (await box(callout)).y))
			.toBeLessThanOrEqual(2);

		const header = editor(page).locator('.kioku-table tr').first();
		await header.getByText('A', { exact: true }).hover();
		await expect
			.poll(async () => {
				const grip = await box(handle(page));
				const row = await box(header);
				return Math.abs(grip.y + grip.height / 2 - (row.y + row.height / 2));
			})
			.toBeLessThanOrEqual(1);
	});

	test('should close the + menu and the block menu on a click elsewhere or Escape', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'First\n\nSecond\n');
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		await editor(page).getByText('First').hover();
		await page.getByRole('button', { name: 'Add a block below' }).click();
		await expect(menu).toBeVisible();
		// The page's margin, beside the text
		await page.mouse.click(1200, 600);
		await expect(menu).toBeHidden();

		await editor(page).getByText('First').hover();
		await page.getByRole('button', { name: 'Add a block below' }).click();
		await expect(menu).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		await editor(page).getByText('Second').hover();
		await handle(page).click();
		const actions = page.getByRole('textbox', { name: 'Search actions' });
		await expect(actions).toBeVisible();
		await page.mouse.click(1200, 600);
		await expect(actions).toBeHidden();
	});

	test('should add a block below with + and open the / menu on it', async ({ page, workspace }) => {
		await openPage(page, workspace, 'First\n\nSecond\n');
		await editor(page).getByText('First').hover();
		await page.getByRole('button', { name: 'Add a block below' }).click();
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		await expect(menu).toBeVisible();
		await expect(editor(page).getByText('Type to filter…')).toBeVisible();

		await page.keyboard.type('heading 2');
		await expect(menu.getByRole('option').first()).toHaveAccessibleName('Heading 2');
		await page.keyboard.press('Enter');
		await expect(menu).toBeHidden();
		await page.keyboard.type('Middle');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('First\n\n## Middle\n\nSecond\n');
	});

	test('should filter the / menu as you type and run the first match on Enter', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/bul');
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		await expect(menu.getByRole('group', { name: 'Filtered results' })).toBeVisible();
		await expect(menu.getByRole('option').first()).toHaveAccessibleName('Bulleted list');
		// Typed at once, before the new item's view has rendered, the text stays in order
		await page.keyboard.press('Enter');
		await page.keyboard.type('Milk');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('Intro\n\n- Milk\n');

		// Characters past the last match close the menu and keep the text
		await page.keyboard.press('Enter');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/zzzz');
		await expect(menu).toBeHidden();
	});

	test('should move a block by dragging its handle, as one undo step', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'One\n\nTwo\n\nThree\n');
		await editor(page).getByText('One').hover();
		const from = await handle(page).boundingBox();
		const to = await editor(page).getByText('Three').boundingBox();
		if (from == null || to == null) {
			throw new Error('No handle or target');
		}
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		// Below the middle of the last block
		await page.mouse.move(to.x + 20, to.y + to.height * 0.8, { steps: 10 });
		await page.mouse.up();
		await expect.poll(() => workspace.read('Blocks.md')).toBe('Two\n\nThree\n\nOne\n');
		await expect(editor(page).locator('.kioku-block-selected')).toHaveText('One');

		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('One\n\nTwo\n\nThree\n');
	});

	test('should select a block with Esc and delete it with Backspace', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'One\n\nTwo\n\nThree\n');
		await editor(page).getByText('Two').click();
		await page.keyboard.press('Escape');
		await expect(editor(page).locator('.kioku-block-selected')).toHaveText('Two');
		await page.keyboard.press('Backspace');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('One\n\nThree\n');
	});

	test('should turn a block into another from the block menu', async ({ page, workspace }) => {
		await openPage(page, workspace, 'One\n\nTwo\n');
		await editor(page).getByText('One').hover();
		await handle(page).click();
		await expect(page.getByRole('textbox', { name: 'Search actions' })).toBeFocused();
		await page.getByRole('option', { name: 'Turn into' }).hover();
		await page
			.getByRole('listbox', { name: 'Turn into' })
			.getByRole('option', { name: 'Heading 1', exact: true })
			.click();
		await expect.poll(() => workspace.read('Blocks.md')).toBe('# One\n\nTwo\n');

		// Searching the menu finds Turn into's blocks too. Typing right after the click reaches the search even
		// before it has focus.
		await editor(page).getByText('Two').hover();
		await handle(page).click();
		await page.keyboard.type('quote');
		await expect(page.getByRole('textbox', { name: 'Search actions' })).toHaveValue('quote');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('# One\n\n> Two\n');
	});

	test('should show each heading level with its own icon in Turn into', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'One\n');
		await editor(page).getByText('One').hover();
		await handle(page).click();
		await page.getByRole('option', { name: 'Turn into' }).hover();
		const menu = page.getByRole('listbox', { name: 'Turn into' });
		for (const [label, icon] of [
			['Heading 1', 'lucide-heading-1'],
			['Heading 2', 'lucide-heading-2'],
			['Heading 3', 'lucide-heading-3'],
			['Toggle heading 1', 'lucide-toggle-heading1'],
			['Toggle heading 2', 'lucide-toggle-heading2'],
			['Toggle heading 3', 'lucide-toggle-heading3']
		] as const) {
			await expect(
				menu.getByRole('option', { name: label, exact: true }).locator('svg')
			).toHaveClass(new RegExp(`\\b${icon}\\b`));
		}
	});

	test('should move a submenu up to fit the window rather than scroll it', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1280, height: 760 });
		await openPage(page, workspace, 'One\n\nTwo\n\nThree\n\nFour\n\nFive\n\nSix\n');
		await editor(page).getByText('Four').hover();
		await handle(page).click();
		await page.getByRole('option', { name: 'Turn into' }).hover();
		const turn = page.getByRole('listbox', { name: 'Turn into' });
		await expect(turn).toBeVisible();
		const box = await turn.boundingBox();
		expect((box?.y ?? 0) + (box?.height ?? Infinity)).toBeLessThanOrEqual(760 - 7);
		expect(await turn.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
	});

	test('should open every menu near the page’s bottom without scrolling the page', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1280, height: 640 });
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`);
		await openPage(page, workspace, `${lines.join('\n\n')}\n\nDue @2026-12-02\n`);
		const last = editor(page).getByText('Line 30', { exact: true });
		await last.scrollIntoViewIfNeeded();
		const scrolled = (): Promise<number[]> =>
			editor(page).evaluate((element) => {
				const tops = [window.scrollY, document.documentElement.scrollTop, document.body.scrollTop];
				for (let node = element.parentElement; node != null; node = node.parentElement) {
					tops.push(node.scrollTop);
				}
				return tops;
			});
		const before = await scrolled();
		const opens = async (menu: Locator, open: () => Promise<void>): Promise<void> => {
			await open();
			await expect(menu).toBeVisible();
			expect(await scrolled()).toEqual(before);
		};

		await last.hover();
		await opens(page.getByRole('listbox', { name: 'Block actions' }), () => handle(page).click());
		await opens(page.getByRole('listbox', { name: 'Turn into' }), () =>
			page.getByRole('option', { name: 'Turn into' }).hover()
		);
		await opens(page.getByRole('listbox', { name: 'Color' }), () =>
			page.getByRole('option', { name: 'Color' }).hover()
		);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await opens(page.getByRole('listbox', { name: 'Mention' }), async () => {
			await last.click();
			await page.keyboard.press('End');
			await page.keyboard.type(' @to');
		});
		await page.keyboard.press('Escape');
		await opens(page.getByRole('listbox', { name: 'Blocks', exact: true }), () =>
			page.keyboard.type(' /')
		);
		await page.keyboard.press('Escape');
		await opens(page.getByRole('textbox', { name: 'Date' }), () =>
			editor(page).locator('.kioku-date-mention').click()
		);
	});

	test('should keep the caret in a list item typed into at once', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('- Milk and eggs');
		await page.keyboard.press('Enter');
		await page.keyboard.type('[ ] Bread');
		await expect
			.poll(() => workspace.read('Blocks.md'))
			.toBe('Intro\n\n- Milk and eggs\n- [ ] Bread\n');
	});

	test('should move a block to another page, with Undo', async ({ page, workspace }) => {
		const garden = await workspace.read('Garden plan.md');
		await openPage(page, workspace, 'One\n\n> [!note]\n> Two\n\nThree\n');
		await editor(page).getByText('Two').hover();
		await handle(page).click();
		await page.getByRole('option', { name: 'Move to…' }).click();
		await page.keyboard.type('gard');
		await page.getByRole('option', { name: 'Garden plan' }).click();
		await expect.poll(() => workspace.read('Blocks.md')).toBe('One\n\nThree\n');
		await expect
			.poll(() => workspace.read('Garden plan.md'))
			.toBe(`${garden.trimEnd()}\n\n> [!note]\n> Two\n`);

		const toast = page.getByRole('dialog').filter({ hasText: 'Moved to Garden plan' });
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.read('Garden plan.md')).toBe(garden);
		await expect.poll(() => workspace.read('Blocks.md')).toBe('One\n\n> [!note]\n> Two\n\nThree\n');
	});

	test('should copy and cut selected blocks as Markdown and paste them as blocks', async ({
		page,
		workspace
	}) => {
		// Records what the page copies, since WebKit's clipboard can't be read in tests
		await page.addInitScript(() => {
			const copied: string[] = [];
			Object.assign(window, { copied });
			Object.defineProperty(navigator, 'clipboard', {
				value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) }
			});
		});
		const copied = (): Promise<string[]> =>
			page.evaluate(() => (window as unknown as { copied: string[] }).copied);
		// The list keeps its `*` as written, since copying takes blocks as the file has them
		await openPage(page, workspace, 'Title\n\n* Milk\n* Eggs\n\n> [!tip]\n> Fresh\n\nEnd\n');
		await editor(page).getByText('Milk').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Shift+ArrowDown');
		await expect(editor(page).locator('.kioku-block-selected')).toHaveCount(2);
		await page.keyboard.press('Meta+c');
		await expect.poll(copied).toEqual(['* Milk\n* Eggs']);

		await editor(page).getByText('Fresh').click();
		await page.keyboard.press('Escape');
		await page.keyboard.press('Meta+x');
		await expect.poll(copied).toEqual(['* Milk\n* Eggs', '> [!tip]\n> Fresh']);
		await expect.poll(() => workspace.read('Blocks.md')).toBe('Title\n\n* Milk\n* Eggs\n\nEnd\n');

		// Pasting the Markdown on a new line makes the blocks again
		await editor(page).getByText('End').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await editor(page).evaluate((element, text) => {
			const data = new DataTransfer();
			data.setData('text/plain', text);
			element.dispatchEvent(
				new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
			);
		}, '> [!tip]\n> Fresh');
		await expect
			.poll(() => workspace.read('Blocks.md'))
			.toBe('Title\n\n* Milk\n* Eggs\n\nEnd\n\n> [!tip]\n> Fresh\n');
	});

	test('should suggest the blocks used last and offer Turn into on a line with text', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/quote');
		await page.keyboard.press('Enter');
		await page.keyboard.type('Said');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('Intro\n\n> Said\n');

		// The / menu suggests it first next time
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' /');
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		const names = (scope: Locator) => () =>
			scope.getByRole('option').evaluateAll((rows) => rows.map((row) => row.ariaLabel));
		// Then common blocks, Quote and Callout among them, so they show without scrolling
		await expect
			.poll(names(menu.getByRole('group', { name: 'Suggested' })))
			.toEqual(['Quote', 'Heading 1', 'Heading 2', 'Bulleted list', 'To-do list', 'Callout']);

		// On a line with text, a block goes below it, and its Turn into row turns the line into it
		await page.keyboard.type('quo');
		await expect.poll(names(menu)).toEqual(['Quote', 'Quote · Turn into']);
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('> Intro \n\n> Said\n');
	});

	test('should nest a block dropped right of a callout’s line in the callout', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, '> [!note]\n> Water at dawn\n\nTwo\n');
		await editor(page).getByText('Two').hover();
		const from = await handle(page).boundingBox();
		const to = await editor(page).getByText('Water at dawn').boundingBox();
		if (from == null || to == null) {
			throw new Error('No handle or target');
		}
		await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
		await page.mouse.down();
		await page.mouse.move(to.x + 80, to.y + to.height * 0.8, { steps: 10 });
		await page.mouse.up();
		await expect
			.poll(() => workspace.read('Blocks.md'))
			.toBe('> [!note]\n> Water at dawn\n>\n> Two\n');
	});

	test('should open the / menu below the caret, and above it near the bottom inside the content area', async ({
		page,
		workspace
	}) => {
		const lines = Array.from({ length: 40 }, (_, i) => `Line ${i + 1}`);
		await openPage(page, workspace, `${lines.join('\n\n')}\n`);
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		const pill = editor(page).locator('.kioku-slash-pill');

		// With room below the line, the menu opens below it, and shows Quote and Callout without scrolling
		await editor(page).getByText('Line 2', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.type(' /');
		await expect(menu).toBeVisible();
		const [line, below] = await Promise.all([box(pill), box(menu)]);
		expect(below.y).toBeGreaterThanOrEqual(line.y + line.height);
		await expect(menu.getByRole('option', { name: 'Quote', exact: true }).first()).toBeInViewport();
		const suggested = menu.getByRole('group', { name: 'Suggested' });
		const callout = await box(suggested.getByRole('option', { name: 'Callout', exact: true }));
		expect(callout.y + callout.height).toBeLessThanOrEqual(below.y + below.height);
		await page.keyboard.press('Escape');

		// Near the bottom it opens above the line, and its top stays inside the content area
		await editor(page).evaluate((element) => {
			const area = scrollArea(element);
			area?.scrollTo({ top: area.scrollHeight });
			function scrollArea(node: Element): Element | null {
				let parent = node.parentElement;
				while (parent != null && !['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) {
					parent = parent.parentElement;
				}
				return parent;
			}
		});
		await editor(page).getByText('Line 40', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.type(' /');
		await expect(menu).toBeVisible();
		const [lastLine, above, area] = await Promise.all([box(pill), box(menu), contentArea(page)]);
		expect(above.y + above.height).toBeLessThanOrEqual(lastLine.y);
		expect(above.y).toBeGreaterThanOrEqual(area.y);
	});

	test('should open the block menu beside the handle without covering its block or the title', async ({
		page,
		workspace
	}) => {
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`);
		await openPage(page, workspace, `${lines.join('\n\n')}\n`);
		const menu = page.locator('[data-block-chrome][aria-label="Block actions"]');
		const title = page.getByRole('textbox', { name: 'Page title' });

		for (const name of ['Line 1', 'Line 9']) {
			const block = editor(page).getByText(name, { exact: true });
			await block.scrollIntoViewIfNeeded();
			await block.hover();
			await handle(page).click();
			await expect(menu).toBeVisible();
			const [menuBox, blockBox, titleBox, area] = await Promise.all([
				box(menu),
				box(block),
				box(title),
				contentArea(page)
			]);
			expect(overlaps(menuBox, blockBox), `${name}'s menu covers it`).toBe(false);
			expect(overlaps(menuBox, titleBox), `${name}'s menu covers the title`).toBe(false);
			expect(menuBox.y).toBeGreaterThanOrEqual(area.y);
			expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(area.y + area.height);
			await page.keyboard.press('Escape');
			await expect(menu).toBeHidden();
		}
	});

	test('should say who last edited a block, naming the agent that wrote it', async ({
		page,
		workspace
	}) => {
		// Versions only by hand, so the agent's edit waits as a change not in a version yet
		await workspace.saveVersionsByHand(page);
		await openPage(page, workspace, 'One\n\nTwo\n');
		await workspace.agent().edit('Blocks.md', 'One\n\nTwo, sharper\n', 'Clearer');
		await expect(editor(page)).toContainText('Two, sharper');

		const footer = page.getByRole('note', { name: 'Last edited' });
		await editor(page).getByText('Two, sharper').hover();
		await handle(page).click();
		await expect(footer).toContainText('Claude Code · not in a version yet');
		await expect(footer).toContainText('2 words, 12 characters');
		await page.keyboard.press('Escape');

		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		await editor(page).getByText('Two, sharper').hover();
		await handle(page).click();
		await expect(footer).toContainText('Claude Code · just now');
		await page.keyboard.press('Escape');

		// The block above is still the person's own version
		await editor(page).getByText('One').hover();
		await handle(page).click();
		await expect(footer).toContainText(/You · /);
	});
});

async function box(
	locator: Locator
): Promise<{ x: number; y: number; width: number; height: number }> {
	const found = await locator.boundingBox();
	if (found == null) {
		throw new Error('Not on screen');
	}
	return found;
}

function overlaps(a: TBox, b: TBox): boolean {
	return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

type TBox = { x: number; y: number; width: number; height: number };

/** The page's scrolling panel below the top bar, which editor popovers stay inside */
async function contentArea(page: Page): Promise<TBox> {
	return editor(page).evaluate((element) => {
		let parent = element.parentElement;
		while (parent != null && !['auto', 'scroll'].includes(getComputedStyle(parent).overflowY)) {
			parent = parent.parentElement;
		}
		const rect = (parent ?? document.documentElement).getBoundingClientRect();
		return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
	});
}

/**
 * Whether the numbered item at `index` among the page's top-level ones shows `number` and a dot. CSS counters
 * can't be read from the DOM, so its lead is compared with itself drawn with the number written in, as two runs
 * of text like the counter and its dot.
 */
async function showsNumber(page: Page, index: number, number: number): Promise<boolean> {
	const item = `.kioku-kernel .ProseMirror > .kk-block:nth-child(${index + 1} of [data-kind='numbered'])`;
	const lead = page.locator(`${item} > .kk-lead`);
	const drawn = await settledShot(lead);
	const written = await page.addStyleTag({
		content: `${item} > .kk-lead::before { content: '${number}' '.' !important; }`
	});
	const expected = await settledShot(lead);
	await written.evaluate((style) => style.parentNode?.removeChild(style));
	return drawn.equals(expected);
}

/** A screenshot of `locator` once two in a row are the same, after any transition has ended */
async function settledShot(locator: Locator): Promise<Buffer> {
	let last = await locator.screenshot({ animations: 'disabled' });
	for (let tries = 0; tries < 20; tries++) {
		const next = await locator.screenshot({ animations: 'disabled' });
		if (next.equals(last)) {
			return next;
		}
		last = next;
	}
	throw new Error('The screenshot never settled');
}
