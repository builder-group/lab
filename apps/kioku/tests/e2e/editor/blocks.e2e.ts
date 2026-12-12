import fs from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
	box,
	clickOnHover,
	editor,
	expect,
	linkedView,
	motionSettled,
	openPage,
	openPalette,
	overlaps,
	settled,
	sidebar,
	test,
	toggle,
	type TBox
} from '../test';

// A view with settings of its own, in the places a block's view is kept
const CARDS = [
	'type: gallery',
	'sort:',
	'  - { property: Rating, direction: descending }',
	'open: center_peek'
];

// The same view in each kind of block and in an embed of one: the page Shelf that shows it, and the file that keeps
// its settings
const VIEW_PLACES = [
	{
		where: 'of an inline database',
		pages: { 'Shelf.md': '```kioku.view@1\ndatabase: reading-list\n```\n' },
		file: 'reading-list/database.yaml'
	},
	{
		where: 'of a linked view',
		pages: {
			'Shelf.md': linkedView('Cards', 'reading-list', ...CARDS).replace(
				/```\n$/,
				'  - name: Other\n    database: reading-list\n```\n'
			)
		},
		file: 'Shelf.md'
	},
	{
		where: 'of a linked view in an embed',
		pages: {
			'Original.md': `:::synced ^shelf\n\n${linkedView('Cards', 'reading-list', ...CARDS)}\n:::\n`,
			'Shelf.md': '![[Original#^shelf]]\n'
		},
		file: 'Original.md'
	}
];

test.describe('blocks', () => {
	test('should show the dashboard view blocks with their rows', async ({ page, playground }) => {
		await page.clock.setFixedTime(new Date('2026-10-14T12:00:00'));
		const before = await playground.read('life-hub.md');
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Life Hub' }).click();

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
		await expect(pillars.getByRole('textbox', { name: 'Database title' })).toHaveText('Pillars');
		await clickOnHover(pillars, pillars.getByRole('button', { name: 'Open Pillars' }));
		await expect(page.getByRole('heading', { name: 'Pillars' })).toBeVisible();
		expect(await playground.read('life-hub.md')).toBe(before);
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
				'```kioku.view@1',
				'database: "Plans & Reviews/Daily Tracking"',
				'```',
				'',
				'- Inside a list',
				'',
				'  ```kioku.view@1',
				'  views:',
				'    - name: All',
				'      database: "Plans & Reviews/Daily Tracking"',
				'      sort:',
				'        - property: Habit 3',
				'          direction: descending',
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
		await expect.poll(async () => (await box(header)).width).toBeGreaterThan(100);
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

	test('should keep a page scrolled down while the views above load', async ({
		page,
		playground
	}) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Life Hub' }).click();
		const inbox = editor(page).getByRole('region', { name: 'Notes · Inbox' });
		await inbox.scrollIntoViewIfNeeded();
		await expect(editor(page).locator('[aria-busy="true"]')).toHaveCount(0);
		await expect(inbox).toBeInViewport();
	});

	test('should show an embed with the database page’s toolbar and switch its view', async ({
		page,
		workspace
	}) => {
		await workspace.write('Books.md', 'Shelf:\n\n```kioku.view@1\ndatabase: reading-list\n```\n');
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
		await expect(page.getByRole('region', { name: 'Reading list · Finished' })).toBeVisible();
		// The view shown is the device's, also on the database's page
		expect(await workspace.read('Books.md')).toBe(
			'Shelf:\n\n```kioku.view@1\ndatabase: reading-list\n```\n'
		);
		await page.getByRole('button', { name: 'Open Reading list' }).click();
		await expect(page.getByRole('button', { name: 'Finished' })).toHaveAttribute(
			'data-current',
			''
		);
	});

	test('should switch a linked view’s views and write a change into the shown one only', async ({
		page,
		workspace
	}) => {
		const finished = linkedView(
			'Done',
			'reading-list',
			'filter:',
			'  - { property: Status, is: Done }'
		);
		const block = finished.replace(
			/```\n$/,
			'  - name: Reading now\n    database: reading-list\n    filter:\n      - property: Status\n        is: Reading\n```\n'
		);
		await openPage(page, workspace, 'Books', `Shelf:\n\n${block}`);
		const done = page.getByRole('region', { name: 'Reading list · Done' });
		await expect(done.getByText('Piranesi')).toBeVisible();
		// The block's own views, not the database's
		await expect(done.getByRole('button', { name: 'All books' })).toHaveCount(0);

		await done.getByRole('button', { name: 'Reading now' }).click();
		const reading = page.getByRole('region', { name: 'Reading list · Reading now' });
		await expect(reading.getByText('The Dispossessed')).toBeVisible();
		await expect(reading.getByText('Piranesi')).toHaveCount(0);
		// The shown view is the device's, never the file's
		expect(await workspace.read('Books.md')).toBe(`Shelf:\n\n${block}`);

		await clickOnHover(reading, reading.getByRole('button', { name: 'View settings' }));
		await page.getByRole('menuitem', { name: /^Properties/ }).click();
		await page.getByRole('button', { name: 'Hide Author' }).click();
		const hidden = block.replace(/```\n$/, '    columns:\n      - Status\n      - Rating\n```\n');
		await expect.poll(() => workspace.read('Books.md')).toBe(`Shelf:\n\n${hidden}`);
	});

	test('should list the page’s headings in a table of contents as they change', async ({
		page,
		workspace
	}) => {
		const text =
			'---\ntitle: Allotment\n---\n# Plan\n\n```kioku.contents@1\n```\n\n## Beds\n\nSoil\n\n:::toggle Paths {heading=2}\nGravel\n:::\n';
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
		// The caret stays where it was, as in Notion, so typing goes on in the heading
		await page.keyboard.type(' tank');
		await expect.poll(() => workspace.read('Allotment.md')).toContain('### Water tank\n');

		// The / menu makes one
		await editor(page).locator('[data-kind="heading"]', { hasText: 'Water' }).click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/table of');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Allotment.md'))
			.toContain('### Water tank\n\n```kioku.contents@1\n```\n');
		await expect(page.getByRole('navigation', { name: 'Table of contents' })).toHaveCount(2);
	});

	test('should show a view’s first 10 rows in a page, load as many more and keep its load limit in the block', async ({
		page,
		playground
	}) => {
		await playground.write('Days.md', `Every day:\n\n${linkedView('All', 'daily')}`);
		playground.commit();
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Days' }).click();
		const days = page.getByRole('region', { name: 'Daily · All' });
		const shownRows = days.locator('[data-row-title]');
		await expect(shownRows).toHaveCount(10);

		// The last row of those loaded, whatever rows above the window the table leaves unmounted as it scrolls
		const lastIs = async (index: number): Promise<void> => {
			await days.getByRole('button', { name: 'Load more' }).scrollIntoViewIfNeeded();
			const row = days.locator(`[data-index="${index}"]`).locator('[data-row-title]');
			await expect(row).toHaveCount(1);
			await expect(days.locator(`[data-index="${index + 1}"]`)).toHaveCount(0);
		};
		await days.getByRole('button', { name: 'Load more' }).click();
		await lastIs(19);

		// Matches Notion: View settings › Layout › Load limit
		await days.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Layout/ }).click();
		await page.getByRole('combobox', { name: 'Load limit' }).click();
		await page.getByRole('option', { name: '25' }).click();
		await expect
			.poll(() => playground.read('Days.md'))
			.toBe(`Every day:\n\n${linkedView('All', 'daily', 'limit: 25')}`);
		await page.keyboard.press('Escape');
		await lastIs(24);
	});

	for (const { where, pages, file } of VIEW_PLACES) {
		test(`should keep every option of a view ${where}, as the database’s page does`, async ({
			page,
			workspace
		}) => {
			const schema = await workspace.read('reading-list/database.yaml');
			await workspace.write(
				'reading-list/database.yaml',
				schema.replace(
					'views:\n',
					`views:\n  - name: Cards\n${CARDS.map((line) => `    ${line}\n`).join('')}`
				)
			);
			for (const [name, text] of Object.entries(pages)) {
				await workspace.write(name, text);
			}
			workspace.commit();
			await workspace.open(page);
			await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
			const view = page.getByRole('region', { name: 'Reading list · Cards' });
			const card = view.getByRole('link', { name: 'The Dispossessed', exact: true });
			await expect(card).toContainText('The ansible chapter is the one to reread.');
			const layout = async (): Promise<void> => {
				await clickOnHover(view, view.getByRole('button', { name: 'View settings' }));
				await page.getByRole('menuitem', { name: /^Layout/ }).click();
			};
			const choose = async (setting: string, option: string): Promise<void> => {
				await page.getByRole('combobox', { name: setting }).click();
				await page.getByRole('option', { name: option }).click();
			};
			const block = (): Promise<string> => workspace.read(file);

			await layout();
			await choose('Card preview', 'None');
			await expect(card).not.toContainText('The ansible chapter');
			await expect.poll(block).toContain('preview: none');
			await choose('Card size', 'Large');
			await expect.poll(block).toContain('card_size: large');
			// A default is taken out, rather than written
			await choose('Open pages in', 'Side peek');
			await expect.poll(block).not.toContain('open:');
			await choose('Card size', 'Medium');
			await expect.poll(block).not.toContain('card_size');
			await page.keyboard.press('Escape');

			await view.getByRole('button', { name: 'Sort' }).click();
			await page.getByRole('button', { name: 'Rating' }).click();
			await page.getByRole('button', { name: 'Delete sort' }).click();
			await expect.poll(block).not.toContain('property: Rating');
		});
	}

	test('should keep a view’s sticky header within its table, leaving with its last row', async ({
		page,
		playground
	}) => {
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`).join('\n\n');
		await playground.write('Days.md', `Every day:\n\n${linkedView('All', 'daily')}\n${lines}\n`);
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
		const header = days.getByRole('columnheader', { name: 'Name' });
		await expect
			.poll(async () => {
				const rowTop = await lastRow.evaluate((row) => row.getBoundingClientRect().top);
				const { y, height } = await box(header);
				return y + height - rowTop;
			})
			.toBeLessThanOrEqual(1);
	});

	test('should show every tool of a view block’s toolbar without the pointer over it, as far apart as its neighbors', async ({
		page,
		workspace
	}) => {
		await workspace.write('Shelf.md', '```kioku.view@1\ndatabase: reading-list\n```\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All books' });
		await expect(embed.getByText('Piranesi')).toBeVisible();
		await page.mouse.move(0, 0);
		await settled(page);
		const lefts: number[] = [];
		for (const name of ['Filter', 'Sort', 'Search in view', 'Open Reading list', 'View settings']) {
			const tool = embed.getByRole('button', { name, exact: true });
			await expect(tool).toHaveCSS('opacity', '1');
			lefts.push((await box(tool)).x);
		}
		const steps = lefts.slice(1).map((left, at) => Math.round(left - (lefts[at] ?? 0)));
		expect(new Set(steps).size).toBe(1);
	});

	test('should keep a view’s toolbar in a narrow column, its settings in one menu and New as +', async ({
		page,
		workspace
	}) => {
		const view = linkedView(
			'All books',
			'reading-list',
			'filter:',
			'  - property: Status',
			'    is: Done'
		).trimEnd();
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

		// Nothing in the toolbar reaches past the column the view sits in; the table's header and its calculations
		// scroll inside it
		await embed.hover();
		const column = editor(page).locator('.kk-column').first();
		await expect
			.poll(async () => {
				const columnRight = await column.evaluate(
					(element) => element.getBoundingClientRect().right
				);
				const buttons = embed.locator(
					'button:not([role="grid"] button):not([aria-label="Calculations"] button)'
				);
				const rights = await buttons.evaluateAll((elements) =>
					elements
						.map((element) => element.getBoundingClientRect())
						.filter((rect) => rect.width > 0)
						.map((rect) => rect.right)
				);
				return Math.max(...rights) - columnRight;
			})
			.toBeLessThanOrEqual(1);
		await expect(embed.getByRole('button', { name: 'Filter', exact: true })).toHaveCount(0);
		await expect(embed.getByRole('button', { name: 'New page in Reading list' })).toBeVisible();
		await expect(embed.getByRole('button', { name: 'Choose a template' })).toHaveCount(0);

		// Filter in View settings shows the view's filter as chips, as its icon does in a wider view
		await expect(embed.getByRole('group', { name: 'Filters and sorts' })).toHaveCount(0);
		await embed.getByRole('button', { name: 'View settings' }).click();
		await page.getByRole('menuitem', { name: /^Filter/ }).click();
		await expect(embed.getByRole('button', { name: 'Status: Done' })).toBeVisible();
	});

	test('should keep a wide view in a callout or a toggle inside it, scrolling sideways there, as Notion does', async ({
		page,
		playground
	}) => {
		const view = ['```kioku.view@1', 'database: Projects', '```'];
		await playground.write(
			'Boxed views.md',
			[
				...view,
				'',
				'> [!note] In a callout',
				...view.map((line) => `> ${line}`),
				'',
				toggle('In a toggle', view.join('\n')),
				''
			].join('\n')
		);
		playground.commit('Add the page');
		await page.setViewportSize({ width: 1280, height: 900 });
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Boxed views', exact: true }).click();
		const views = page.getByRole('region', { name: /^Projects · / });
		const rightOf = async (locator: Locator): Promise<number> => {
			const { x, width } = await box(locator);
			return x + width;
		};
		const tableOf = (view: Locator): Locator => view.locator('[data-slot="table-scroll"]');
		// The views above the toggle grow once their rows load, which would move it from under a click meanwhile
		await expect(views).toHaveCount(2);
		await expect(tableOf(views.nth(0))).toBeVisible();
		await expect(tableOf(views.nth(1))).toBeVisible();
		await editor(page).getByRole('button', { name: 'Open toggle' }).click();
		await expect(views).toHaveCount(3);

		// The page's own view runs past the text, so it is wider than the callout
		const callout = editor(page).locator('.kioku-callout');
		await expect
			.poll(async () => (await rightOf(tableOf(views.first()))) - (await rightOf(callout)))
			.toBeGreaterThan(0);

		// One in a callout or a toggle ends inside it, and its columns past that edge scroll sideways there
		const boxes = [
			{ view: views.nth(1), around: callout },
			{ view: views.nth(2), around: editor(page).locator('[data-kind="toggle"]') }
		];
		for (const { view, around } of boxes) {
			const table = tableOf(view);
			await expect
				.poll(async () => (await rightOf(table)) - (await rightOf(around)))
				.toBeLessThanOrEqual(0);
			await expect
				.poll(() => table.evaluate((element) => element.scrollWidth > element.clientWidth))
				.toBe(true);
		}
	});

	test('should name a view by its tab in a narrow column and show its rows’ icons, as Notion does', async ({
		page,
		workspace
	}) => {
		const view = (name: string): string => linkedView(name, 'reading-list', 'type: list').trimEnd();
		await workspace.write(
			'Focus.md',
			`::::columns\n:::column\n${view('Finished')}\n:::\n\n:::column\n${view('All books')}\n:::\n\n:::column\nRight\n:::\n::::\n`
		);
		const book = await workspace.read('reading-list/piranesi.md');
		await workspace.write('reading-list/piranesi.md', book.replace('---\n', '---\nicon: 📗\n'));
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
		await expect(embed.getByRole('textbox', { name: 'Database title' })).toHaveText('Reading list');
		await embed.getByRole('button', { name: 'Open Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	});

	test('should give a view’s name its room in a narrow column, a lone tab going first', async ({
		page,
		workspace
	}) => {
		// A database with one view, whose tab names nothing its name doesn't
		await workspace.write(
			'Packing for trips/database.yaml',
			'properties:\n  - name: Country\n    type: text\nviews:\n  - name: All\n'
		);
		await workspace.write('Packing for trips/Rome.md', '---\nCountry: Italy\n---\n');
		const view = '```kioku.view@1\ndatabase: Packing for trips\n```';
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
		await expect(name).toHaveText('Packing for trips');
		await expect
			.poll(() => name.evaluate((field) => field.scrollWidth <= field.clientWidth))
			.toBe(true);
		await expect(embed.getByRole('button', { name: /^All/ })).toHaveCount(0);

		// The layout the tab switched is in View settings, as in Notion's
		await clickOnHover(embed, embed.getByRole('button', { name: 'View settings' }));
		await page.getByRole('menuitem', { name: /^Layout/ }).click();
		// Notion's grid of layout tiles, which keeps the panel open on the new layout
		await page
			.getByRole('radiogroup', { name: 'Layout' })
			.getByRole('radio', { name: 'List' })
			.click();
		const yaml = (): Promise<string> => workspace.read('Packing for trips/database.yaml');
		await expect.poll(yaml).toContain('type: list');
		await expect(page.getByRole('radio', { name: 'List' })).toHaveAttribute('aria-checked', 'true');
		// The four tiles are one row, so ↓ and ↑ step along it as → and ← do, rather than by a row of three
		await page.getByRole('radio', { name: 'List' }).press('ArrowDown');
		await expect(page.getByRole('radio', { name: 'Gallery' })).toBeFocused();
		await expect(page.getByRole('radio', { name: 'Gallery' })).toHaveAttribute(
			'aria-checked',
			'true'
		);
		await page.keyboard.press('ArrowUp');
		await expect(page.getByRole('radio', { name: 'List' })).toBeFocused();
		await expect.poll(yaml).toContain('type: list');
	});

	test('should hide a view’s database title from its Layout settings, kept in its block, its tabs staying, as Notion does', async ({
		page,
		workspace
	}) => {
		const block = '```kioku.view@1\ndatabase: reading-list\n```';
		await workspace.write('Shelf.md', `${block}\n`);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Shelf' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All books' });
		const title = embed.getByRole('textbox', { name: 'Database title' });
		await expect(title).toBeVisible();

		const setTitleShown = async (): Promise<void> => {
			await clickOnHover(embed, embed.getByRole('button', { name: 'View settings' }));
			await page.getByRole('menuitem', { name: /^Layout/ }).click();
			await page.getByRole('switch', { name: 'Show database title' }).click();
			await page.keyboard.press('Escape');
		};
		await setTitleShown();
		await expect
			.poll(() => workspace.read('Shelf.md'))
			.toBe('```kioku.view@1\ndatabase: reading-list\nshow_title: false\n```\n');
		await expect(title).toHaveCount(0);
		await expect(embed.getByRole('button', { name: /^All books/ })).toBeVisible();
		await expect(embed.getByRole('button', { name: 'Finished' })).toBeVisible();

		await setTitleShown();
		await expect.poll(() => workspace.read('Shelf.md')).toBe(`${block}\n`);
		await expect(title).toBeVisible();
	});

	test('should keep a view’s filter and sort chips hidden in a page until its Filter or Sort is clicked', async ({
		page,
		workspace
	}) => {
		const block = linkedView(
			'All books',
			'reading-list',
			'filter:',
			'  - property: Status',
			'    is: Done',
			'sort:',
			'  - property: Rating',
			'    direction: descending'
		);
		await workspace.write('Books.md', `Shelf:\n\n${block}\n`);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All books' });
		await expect(embed.getByLabel('1 page', { exact: true })).toBeVisible();
		await expect(embed.getByRole('group', { name: 'Filters and sorts' })).toHaveCount(0);

		await clickOnHover(embed, embed.getByRole('button', { name: 'Sort', exact: true }));
		await expect(embed.getByRole('button', { name: 'Status: Done' })).toBeVisible();
		await expect(
			embed
				.getByRole('group', { name: 'Filters and sorts' })
				.getByRole('button', { name: /^Rating/ })
		).toBeVisible();

		// The database's own page shows its view's chips at once
		await embed.getByRole('button', { name: 'Open Reading list' }).click();
		await page.getByRole('button', { name: 'Finished' }).click();
		await expect(page.getByRole('button', { name: 'Status: Done' })).toBeVisible();
	});

	test('should group an embed and choose its columns from its own toolbar', async ({
		page,
		workspace
	}) => {
		await workspace.write(
			'Books.md',
			`Shelf:\n\n${linkedView('All books', 'reading-list', 'columns: [Status, Author]')}`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Books' }).click();
		const embed = page.getByRole('region', { name: 'Reading list · All books' });
		await expect(embed.getByRole('columnheader', { name: 'Author' })).toBeVisible();
		await expect(embed.getByRole('columnheader', { name: 'Rating' })).toBeHidden();

		await clickOnHover(embed, embed.getByRole('button', { name: 'View settings' }));
		await page.getByRole('menuitem', { name: /^Group/ }).click();
		await page.getByRole('combobox', { name: 'Group by' }).click();
		await page.getByRole('option', { name: 'Status' }).click();
		await expect
			.poll(() => workspace.read('Books.md'))
			.toContain('    group_by:\n      property: Status\n    columns: [Status, Author]\n```');
		await page.keyboard.press('Escape');
		await expect(embed.getByRole('button', { name: /^Reading\s*1$/ })).toBeVisible();

		await clickOnHover(embed, embed.getByRole('button', { name: 'View settings' }));
		await page.getByRole('menuitem', { name: /^Properties/ }).click();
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
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Today');
		// Beside the one its repeat made as the workspace opened
		await expect
			.poll(() => playground.read('daily/today-2.md'))
			.toMatch(/^---\ntitle: Today\nArchived: false\n---\n## Plan\n\n- \[ \] Three priorities\n/);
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

	test('should mark nested numbered items 1., a. and i. by depth, as Notion does, keeping digits in the file', async ({
		page,
		workspace
	}) => {
		const source = '1. One\n   1. Two\n      1. Three\n         1. Four\n      2. Five\n';
		await workspace.write('Lists.md', source);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Lists' }).click();

		await expect(editor(page).locator('.kk-block[data-kind="numbered"]')).toHaveCount(5);
		// The nth numbered item under the item at `parent`
		const nested = (parent: string, n: number) =>
			`${parent} > .kk-content > .kk-group > .kk-block:nth-child(${n} of [data-kind='numbered'])`;
		const one = `.kioku-kernel .ProseMirror > .kk-block[data-kind='numbered']`;
		const two = nested(one, 1);
		const three = nested(two, 1);
		for (const [item, text, marker] of [
			[one, 'One', '1'],
			[two, 'Two', 'a'],
			[three, 'Three', 'i'],
			[nested(three, 1), 'Four', '1'],
			[nested(two, 2), 'Five', 'ii']
		] as const) {
			expect(await showsMarker(page, item, marker), `${text} shows ${marker}.`).toBe(true);
		}
		expect(await workspace.read('Lists.md')).toBe(source);
	});

	test('should insert callouts and toggles and read them back @smoke', async ({
		page,
		workspace
	}) => {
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
		await expect(page.getByRole('textbox', { name: 'Page title' })).toHaveText('Garden plan');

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
			.toBe('See [[Garden plan]] for beds. Also [[welcome]] \n');
	});

	test('should link the page a [[ search finds for what was typed, also with Enter pressed at once', async ({
		page,
		workspace
	}) => {
		await workspace.write('Links.md', 'Read\n');
		await workspace.write('Garden.md', 'Beds.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();
		await editor(page).getByText('Read').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' [[Garden');
		const search = page.getByRole('listbox', { name: 'Link to page' });
		await expect(search.getByRole('option').first()).toHaveAccessibleName('Garden');

		// The rest of the title and Enter without waiting for the list to show it
		await page.keyboard.type(' plan');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read('Links.md')).toBe('Read [[garden-plan]] \n');
	});

	test('should say how many more pages match the [[ search than show, and show them on a click, as Notion does', async ({
		page,
		workspace
	}) => {
		await workspace.write('Links.md', 'Read\n');
		for (let n = 1; n <= 12; n++) {
			await workspace.write(`Zeppelin ${String(n)}.md`, 'A trip.\n');
		}
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();
		await editor(page).getByText('Read').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' [[Zeppelin');
		const search = page.getByRole('listbox', { name: 'Link to page' });
		const trips = search.getByRole('option', { name: /^Zeppelin \d+$/ });
		await expect(trips).toHaveCount(8);
		await expect(search.getByText('4 more results')).toBeVisible();
		await search.getByRole('option', { name: 'More results' }).click();
		await expect(trips).toHaveCount(12);
		await expect(search.getByRole('option', { name: 'More results' })).toBeHidden();
	});

	test('should offer the page visited last first among pages the [[ search finds alike, as ⌘K does', async ({
		page,
		workspace
	}) => {
		await workspace.write('Links.md', 'Read\n');
		await workspace.write('Garden log.md', 'Sowed.\n');
		await workspace.write('Garden notes.md', 'Mulch.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Garden notes' }).click();
		await expect(editor(page).getByText('Mulch.')).toBeVisible();
		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();
		await editor(page).getByText('Read').click();
		await page.keyboard.press('End');

		await page.keyboard.type(' [[Garden');

		const search = page.getByRole('listbox', { name: 'Link to page' });
		await expect(search.getByRole('option').first()).toHaveAccessibleName(/^Garden notes/);
	});

	test('should offer a database in the [[ search, as Notion does, and link it by its folder', async ({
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
		await expect.poll(() => workspace.read('Links.md')).toBe('Read [[reading-list]] \n');
		await editor(page).getByRole('link', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
	});

	test('should show a link to a database with its icon, or the table glyph without one, never the page glyph, and no second emoji', async ({
		page,
		workspace
	}) => {
		// Each database has a page beside its folder that introduces it, as a Notion import's do; Notes has no icon
		await workspace.write('Books.md', 'What I read.\n');
		await workspace.write('Books/database.yaml', 'icon: "📚"\nproperties: []\n');
		await workspace.write('Notes.md', 'Loose notes.\n');
		await workspace.write('Notes/database.yaml', 'properties: []\n');
		await workspace.write(
			'Links.md',
			'[[Notes|Jottings]]\n\n[[Books|Library]]\n\n[[Garden plan]]\n\n[[Welcome|👋 Welcome]]\n\n[[Welcome|🌱 Start here]]\n\n⭕ [[Welcome|Today]]\n\nSee [[Welcome|the welcome]]\n'
		);
		await workspace.write(
			'welcome.md',
			`---\nicon: 👋\n---\n${await workspace.read('welcome.md')}`
		);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Links' }).click();

		const icon = (name: string) =>
			editor(page).getByRole('link', { name }).locator('.kioku-wikilink-icon');
		await expect(icon('Library')).toHaveText('📚');
		// A database without an icon shows the table glyph and a page without one the page glyph, as Notion's do
		await expect(icon('Jottings').locator('svg rect')).toBeVisible();
		await expect(icon('Garden plan').locator('svg')).toBeVisible();
		await expect(icon('Garden plan').locator('svg rect')).toHaveCount(0);
		// A link whose text brings an emoji, in its label or right before it, shows no second one, as Notion's
		// "⭕ Today" doesn't
		await expect(icon('👋 Welcome')).toBeHidden();
		await expect(icon('🌱 Start here')).toBeHidden();
		await expect(icon('Today')).toBeHidden();
		await expect(icon('the welcome')).toHaveText('👋');
	});

	test('should end the @ menu in a new page by the typed title, as Notion’s does', async ({
		page,
		workspace
	}) => {
		await workspace.write('Seeds.md', 'Sow in March.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Seeds' }).click();
		await editor(page).getByText('Sow in March.').click();
		await page.keyboard.press('End');
		await page.keyboard.type(' @Zinnia');
		const menu = page.getByRole('listbox', { name: 'Mention' });
		await expect(menu.getByRole('option').last()).toHaveAccessibleName('New page Zinnia');
		// What was typed is on the gray pill the / menu's has, until the menu closes
		const pill = editor(page).locator('.kioku-query-pill');
		await expect(pill).toHaveText('@Zinnia');
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();
		await expect(pill).toHaveCount(0);
		await page.keyboard.type('s');
		await expect(pill).toHaveText('@Zinnias');
		await page.keyboard.press('Backspace');
		await expect(menu.getByRole('option').last()).toHaveAccessibleName('New page Zinnia');
		await page.keyboard.press('Enter');
		await expect(menu).toBeHidden();
		await expect(pill).toHaveCount(0);
		await expect.poll(() => workspace.read('Seeds.md')).toContain('Sow in March. [[Zinnia]]');
	});

	test('should show where each page is under its title in the @ and [[ menus, as Notion’s do', async ({
		page,
		workspace
	}) => {
		await workspace.write('kioku.yaml', 'format: 1\nname: Allotment\n');
		await workspace.write('Seeds.md', 'Sow in March.\n');
		await workspace.write('Beds.md', '# Beds\n');
		await workspace.write('Beds/Raised beds.md', 'Two by four.\n');
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Seeds' }).click();
		await editor(page).getByText('Sow in March.').click();
		await page.keyboard.press('End');

		await page.keyboard.type(' @Raised');
		const mention = page.getByRole('listbox', { name: 'Mention' });
		await expect(mention.getByRole('option', { name: 'Raised beds' })).toContainText('Beds');
		await page.keyboard.press('Escape');

		await page.keyboard.type(' [[Beds');
		const link = page.getByRole('listbox', { name: 'Link to page' });
		// A page at the top level is in the workspace, by its name
		await expect(link.getByRole('option', { name: 'Beds', exact: true })).toContainText(
			'Allotment'
		);
	});
});

test.describe('block chrome', () => {
	function handle(page: Page): Locator {
		return page.getByRole('button', { name: 'Drag to move, click for block actions' });
	}

	test('should line the handle up with a box block’s top and center it on a table’s header row, as Notion does [H1] @visual', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'Blocks',
			'Intro\n\n```js\nconst answer = 42;\n```\n\n> [!tip]\n> A callout\n\n| A | B |\n| - | - |\n| a | b |\n'
		);
		const code = editor(page).locator('.kioku-code');
		await code.getByText('answer').hover();
		await expect
			.poll(async () => Math.abs((await box(handle(page))).y - (await box(code)).y))
			.toBeLessThanOrEqual(2);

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

	test('should stand the + and the handle at their block’s own indent, also in a callout, a colored toggle or a synced block, as Notion does [H2]', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'Blocks',
			'Plain\n\n> [!tip] Callout\n>\n> In callout\n\n- [ ] To-do {background=red}\n\n  In color\n\n:::synced ^shared\n\nSynced\n\nIn synced\n\n:::\n'
		);
		const add = page.getByRole('button', { name: 'Add a block below' });
		/** How far the handle ends before the block holding `text`, `null` until it is level with it */
		const room = async (text: string): Promise<number | null> => {
			const own = editor(page).locator('.kk-block', { hasText: text }).last();
			const [grip, at] = await Promise.all([box(handle(page)), box(own)]);
			const isLevel = grip.y < at.y + at.height && grip.y + grip.height > at.y;
			return isLevel ? at.x - (grip.x + grip.width) : null;
		};
		await editor(page).getByText('Plain').hover();
		await expect.poll(() => room('Plain')).not.toBeNull();
		const plain = await room('Plain');
		for (const text of ['In callout', 'In color', 'In synced']) {
			await editor(page).getByText(text).hover();
			await expect.poll(() => room(text), text).toBeCloseTo(plain ?? 0, 0);
			// Over the frame's edge too it is there to press
			await add.hover();
			await expect(add).toBeVisible();
		}
	});

	test('should close the + menu and the block menu on a click elsewhere or Escape', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'First\n\nSecond\n');
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		await clickOnHover(
			editor(page).getByText('First'),
			page.getByRole('button', { name: 'Add a block below' })
		);
		await expect(menu).toBeVisible();
		// Elsewhere on the page, its title
		await page.getByRole('textbox', { name: 'Page title' }).click();
		await expect(menu).toBeHidden();

		await clickOnHover(
			editor(page).getByText('First'),
			page.getByRole('button', { name: 'Add a block below' })
		);
		await expect(menu).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		await clickOnHover(editor(page).getByText('Second'), handle(page));
		const actions = page.getByRole('textbox', { name: 'Search actions' });
		await expect(actions).toBeVisible();
		await page.getByRole('textbox', { name: 'Page title' }).click();
		await expect(actions).toBeHidden();
	});

	test('should add a block below with + and open the / menu on it', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Blocks', 'First\n\nSecond\n');
		await clickOnHover(
			editor(page).getByText('First'),
			page.getByRole('button', { name: 'Add a block below' })
		);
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

	test('should say what a / menu row makes once the pointer or the keys rest on it', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/database');
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		const inline = menu.getByRole('option', { name: 'Database - Inline' });
		const tooltip = page.locator('[data-slot="tooltip"]');

		await inline.hover();
		await expect(tooltip).toHaveText('A new database in this page.');
		const [row, beside] = [await box(page.locator('[data-slash-menu]')), await box(tooltip)];
		expect(beside.x).toBeGreaterThanOrEqual(row.x + row.width);

		await page.keyboard.press('ArrowDown');
		await expect(tooltip).toHaveText('A new database as its own page.');
		await page.keyboard.press('ArrowDown');
		await expect(tooltip).toHaveText('Views of a database from elsewhere, kept in this page.');

		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();
		await expect(tooltip).toHaveCount(0);
	});

	test('should filter the / menu as you type and run the first match on Enter @smoke', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'Intro\n');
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

	test('should leave the keys that end an input method composition to it in the / and @ menus', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'Intro\n');
		await editor(page).getByText('Intro').click();
		await page.keyboard.press('End');
		await page.keyboard.press('Enter');
		await page.keyboard.type('/bul');
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		await expect(menu.getByRole('option').first()).toHaveAccessibleName('Bulleted list');
		// The Enter that confirms a conversion and the Escape that cancels one
		await composingKeys(page, ['Enter', 'Escape'], { isComposing: true });
		await expect(menu).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(menu).toBeHidden();

		await page.keyboard.press('Enter');
		await page.keyboard.type('@tod');
		const mentions = page.getByRole('listbox', { name: 'Mention' });
		await expect(mentions.getByRole('option', { name: 'Today' })).toBeVisible();
		await composingKeys(page, ['Enter'], { isComposing: true });
		await expect(mentions).toBeVisible();
		await page.keyboard.press('Escape');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('Intro\n\n/bul\n\n@tod\n');

		// ⌘K's field, where WebKit's last Enter of a composition comes with only its key code
		const palette = await openPalette(page, 'garden');
		await expect(palette.getByRole('option', { name: /Garden plan/ }).first()).toBeVisible();
		await composingKeys(page, ['Enter'], { keyCode: 229 });
		await expect(palette).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(palette).toBeHidden();
	});

	test('should lay out each right-to-left line, table cell and title right to left', async ({
		page,
		workspace
	}) => {
		await openPage(
			page,
			workspace,
			'שלום',
			'Hello\n\nשלום עולם\n\n| a | b |\n| - | - |\n| עולם | x |\n'
		);
		const direction = (locator: Locator): Promise<string> =>
			locator.evaluate((element) => getComputedStyle(element).direction);
		expect(await direction(editor(page).locator('.kk-line', { hasText: 'שלום עולם' }))).toBe('rtl');
		expect(await direction(editor(page).locator('.kk-line', { hasText: 'Hello' }))).toBe('ltr');
		expect(await direction(editor(page).locator('td', { hasText: 'עולם' }))).toBe('rtl');
		expect(await direction(editor(page).locator('td', { hasText: 'x' }))).toBe('ltr');
		expect(await direction(page.getByRole('textbox', { name: 'Page title' }))).toBe('rtl');
	});

	test('should move a block by dragging its handle, as one undo step @smoke', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n');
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
		await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n');
		await editor(page).getByText('Two').click();
		await page.keyboard.press('Escape');
		await expect(editor(page).locator('.kioku-block-selected')).toHaveText('Two');
		await page.keyboard.press('Backspace');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('One\n\nThree\n');
	});

	test('should turn a block into another from the block menu', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n');
		await clickOnHover(editor(page).getByText('One'), handle(page));
		await expect(page.getByRole('textbox', { name: 'Search actions' })).toBeFocused();
		await clickOnHover(
			page.getByRole('option', { name: 'Turn into' }),
			page
				.getByRole('listbox', { name: 'Turn into' })
				.getByRole('option', { name: 'Heading 1', exact: true })
		);
		await expect.poll(() => workspace.read('Blocks.md')).toBe('# One\n\nTwo\n');

		// Searching the menu finds Turn into's blocks too. Typing right after the click reaches the search even
		// before it has focus.
		await clickOnHover(editor(page).getByText('Two'), handle(page));
		await page.keyboard.type('quote');
		await expect(page.getByRole('textbox', { name: 'Search actions' })).toHaveValue('quote');
		await page.keyboard.press('Enter');
		await expect.poll(() => workspace.read('Blocks.md')).toBe('# One\n\n> Two\n');
	});

	test('should list Color’s every color under its sections when the block menu’s search names Color, as Notion’s', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'One\n');
		await clickOnHover(editor(page).getByText('One'), handle(page));
		await page.keyboard.type('co');
		const list = page.getByRole('listbox', { name: 'Block actions' });
		await expect(list.getByText('Text color', { exact: true })).toBeVisible();
		await expect(list.getByText('Background color', { exact: true })).toBeVisible();
		await expect(list.getByRole('option', { name: 'Color', exact: true })).toHaveCount(0);
		await list.getByRole('option', { name: 'Red background' }).click();
		await expect.poll(() => workspace.read('Blocks.md')).toContain('red');

		// A section's name finds that section alone
		await clickOnHover(editor(page).getByText('One'), handle(page));
		await page.keyboard.type('backgr');
		await expect(list.getByRole('option', { name: 'Blue background' })).toBeVisible();
		await expect(list.getByRole('option', { name: 'Blue text' })).toHaveCount(0);
	});

	test('should show each heading level with its own icon in Turn into', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'One\n');
		await clickOnHover(editor(page).getByText('One'), handle(page));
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

	test('should open a submenu level with its row where it fits whole, else slide it up to show whole, as AppKit’s and Notion’s', async ({
		page,
		workspace
	}) => {
		await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n\nThree\n\nFour\n\nFive\n\nSix\n');
		const turn = page.getByRole('listbox', { name: 'Turn into' });
		const open = async (block: string): Promise<{ row: TBox; list: TBox }> => {
			await clickOnHover(editor(page).getByText(block, { exact: true }), handle(page));
			const row = page.getByRole('option', { name: 'Turn into' });
			await expect(row).toBeVisible();
			await motionSettled(page);
			await row.hover();
			await expect(turn).toBeVisible();
			return { row: await box(row), list: await box(turn) };
		};
		const close = async (): Promise<void> => {
			await page.keyboard.press('Escape');
			await page.keyboard.press('Escape');
			await expect(turn).toBeHidden();
		};
		// Every row it shows is whole, but for the few pixels of the next one under its bottom inset
		const rowsWhole = (): Promise<boolean> =>
			turn.evaluate((element) => {
				const shown = element.getBoundingClientRect();
				return [...element.querySelectorAll('[role="option"]')].every((row) => {
					const { top, bottom, height } = row.getBoundingClientRect();
					const visible = Math.min(bottom, shown.bottom) - Math.max(top, shown.top);
					return visible <= 5.5 || visible >= height - 0.5;
				});
			});
		const scrolls = (): Promise<boolean> =>
			turn.evaluate((element) => element.scrollHeight > element.clientHeight + 1);

		// Room for it whole below its row: level with the row
		await page.setViewportSize({ width: 1280, height: 760 });
		let placed = await open('One');
		expect(Math.abs(placed.list.y - placed.row.y)).toBeLessThanOrEqual(5);
		expect(await scrolls()).toBe(false);
		await close();

		// Not whole below its row: it slides up to show every row, the edge's margin above the window's bottom, as
		// Notion's Color shows its twenty
		placed = await open('Four');
		expect(placed.list.y).toBeLessThan(placed.row.y - 24);
		expect(placed.list.y + placed.list.height).toBeGreaterThan(760 - 14);
		expect(placed.list.y + placed.list.height).toBeLessThanOrEqual(760 - 11);
		expect(await scrolls()).toBe(false);
		await close();

		// Taller than the window: only what doesn't fit scrolls, ending on a whole row
		await page.setViewportSize({ width: 1280, height: 400 });
		placed = await open('One');
		expect(placed.list.y).toBeLessThan(placed.row.y - 24);
		expect(placed.list.y + placed.list.height).toBeGreaterThan(400 - 14);
		expect(placed.list.y + placed.list.height).toBeLessThanOrEqual(400 - 11);
		expect(await rowsWhole()).toBe(true);
	});

	test('should open every menu near the page’s bottom without scrolling the page', async ({
		page,
		workspace
	}) => {
		await page.setViewportSize({ width: 1280, height: 640 });
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`);
		await openPage(page, workspace, 'Blocks', `${lines.join('\n\n')}\n\nDue @2026-12-02\n`);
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

	test('should open a view block’s menu from its handle without scrolling the page, where the view is taller than the window', async ({
		page,
		playground
	}) => {
		await page.setViewportSize({ width: 1280, height: 640 });
		await openPage(
			page,
			playground,
			'Days',
			`Intro\n\n${linkedView('Days', 'daily', 'limit: 50')}\nAfter the days\n`
		);
		const view = editor(page).locator('[data-kind="view"]');
		// The block's top in the window, its end and the line after it far below
		await editor(page).getByText('Intro', { exact: true }).scrollIntoViewIfNeeded();
		await expect
			.poll(async () => (await box(editor(page).getByText('After the days'))).y)
			.toBeGreaterThan(640);
		const scrolled = (): Promise<number[]> =>
			editor(page).evaluate((element) => {
				const tops = [window.scrollY];
				for (let node = element.parentElement; node != null; node = node.parentElement) {
					tops.push(node.scrollTop);
				}
				return tops;
			});
		const before = await scrolled();
		await clickOnHover(view.getByRole('row').first(), handle(page));
		const menu = page.getByRole('listbox', { name: 'Block actions' });
		await expect(menu).toBeVisible();
		await settled(page);
		expect(await scrolled()).toEqual(before);
		await expect(menu).toBeInViewport();
	});

	test('should keep the caret in a list item typed into at once', async ({ page, workspace }) => {
		await openPage(page, workspace, 'Blocks', 'Intro\n');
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
		const garden = await workspace.read('garden-plan.md');
		await openPage(page, workspace, 'Blocks', 'One\n\n> [!note]\n> Two\n\nThree\n');
		await clickOnHover(editor(page).getByText('Two'), handle(page));
		await page.getByRole('option', { name: 'Move to…' }).click();
		await page.keyboard.type('gard');
		await page.getByRole('option', { name: 'Garden plan' }).click();
		await expect.poll(() => workspace.read('Blocks.md')).toBe('One\n\nThree\n');
		await expect
			.poll(() => workspace.read('garden-plan.md'))
			.toBe(`${garden.trimEnd()}\n\n> [!note]\n> Two\n`);

		const toast = page.getByRole('dialog').filter({ hasText: 'Moved to Garden plan' });
		await toast.getByRole('button', { name: 'Undo' }).click();
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(garden);
		await expect.poll(() => workspace.read('Blocks.md')).toBe('One\n\n> [!note]\n> Two\n\nThree\n');
	});

	test('should bring a page back byte for byte when ⌘Z takes back a Move to, its table’s padding included', async ({
		page,
		workspace
	}) => {
		const garden = await workspace.read('garden-plan.md');
		const table = '| Crop | Rows |\n|---|---:|\n| Beans   |  4 |\n| Kale | 12   |\n';
		const text = `One\n\nMove me\n\n${table}\nEnd\n`;
		await openPage(page, workspace, 'Blocks', text);
		await clickOnHover(editor(page).getByText('Move me'), handle(page));
		await page.getByRole('option', { name: 'Move to…' }).click();
		await page.keyboard.type('gard');
		await page.getByRole('option', { name: 'Garden plan' }).click();
		await expect.poll(() => workspace.read('Blocks.md')).toBe(`One\n\n${table}\nEnd\n`);

		await page.keyboard.press('Meta+z');
		await expect.poll(() => workspace.read('garden-plan.md')).toBe(garden);
		await expect.poll(() => workspace.read('Blocks.md')).toBe(text);
	});

	test('should copy and cut selected blocks as Markdown and paste them as blocks @smoke', async ({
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
		await openPage(
			page,
			workspace,
			'Blocks',
			'Title\n\n* Milk\n* Eggs\n\n> [!tip]\n> Fresh\n\nEnd\n'
		);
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
		await openPage(page, workspace, 'Blocks', 'Intro\n');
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
		await openPage(page, workspace, 'Blocks', '> [!note]\n> Water at dawn\n\nTwo\n');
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
		await openPage(page, workspace, 'Blocks', `${lines.join('\n\n')}\n`);
		const menu = page.getByRole('listbox', { name: 'Blocks' });
		const pill = editor(page).locator('.kioku-query-pill');

		// With room below the line, the menu opens below it, and shows Quote and Callout without scrolling
		await editor(page).getByText('Line 2', { exact: true }).click();
		await page.keyboard.press('End');
		await page.keyboard.type(' /');
		await expect(menu).toBeVisible();
		const suggested = menu.getByRole('group', { name: 'Suggested' });
		await expect
			.poll(async () => {
				const [line, below] = [await box(pill), await box(menu)];
				const callout = await box(suggested.getByRole('option', { name: 'Callout', exact: true }));
				return [
					below.y >= line.y + line.height,
					callout.y + callout.height <= below.y + below.height
				];
			})
			.toEqual([true, true]);
		await expect(menu.getByRole('option', { name: 'Quote', exact: true }).first()).toBeInViewport();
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
		await expect
			.poll(async () => {
				const [lastLine, above, area] = [await box(pill), await box(menu), await contentArea(page)];
				return [above.y + above.height <= lastLine.y, above.y >= area.y];
			})
			.toEqual([true, true]);
	});

	test('should open the block menu beside the handle without covering its block or the title', async ({
		page,
		workspace
	}) => {
		const lines = Array.from({ length: 30 }, (_, i) => `Line ${i + 1}`);
		await openPage(page, workspace, 'Blocks', `${lines.join('\n\n')}\n`);
		const menu = page.locator('[data-block-chrome][aria-label="Block actions"]');
		const title = page.getByRole('textbox', { name: 'Page title' });

		for (const name of ['Line 1', 'Line 9']) {
			const block = editor(page).getByText(name, { exact: true });
			await block.scrollIntoViewIfNeeded();
			await clickOnHover(block, handle(page));
			await expect(menu).toBeVisible();
			// Covering neither its block nor the title, inside the content area
			await expect
				.poll(async () => {
					const [menuBox, area] = [await box(menu), await contentArea(page)];
					return [
						overlaps(menuBox, await box(block)),
						overlaps(menuBox, await box(title)),
						menuBox.y >= area.y && menuBox.y + menuBox.height <= area.y + area.height
					];
				}, `${name}'s menu`)
				.toEqual([false, false, true]);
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
		await openPage(page, workspace, 'Blocks', 'One\n\nTwo\n');
		await workspace.agent().edit('Blocks.md', 'One\n\nTwo, sharper\n', 'Clearer');
		await expect(editor(page)).toContainText('Two, sharper');

		const footer = page.getByRole('note', { name: 'Last edited' });
		await clickOnHover(editor(page).getByText('Two, sharper'), handle(page));
		await expect(footer).toContainText('Claude Code · not in a version yet');
		await expect(footer).toContainText('2 words, 12 characters');
		await page.keyboard.press('Escape');

		await page.keyboard.press('Meta+s');
		await expect.poll(() => workspace.lastVersion()).toContain('Kioku-Agent: Claude Code');
		await clickOnHover(editor(page).getByText('Two, sharper'), handle(page));
		await expect(footer).toContainText('Claude Code · just now');
		await page.keyboard.press('Escape');

		// The block above is still the person's own version
		await clickOnHover(editor(page).getByText('One'), handle(page));
		await expect(footer).toContainText(/You · /);
	});
});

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
	return showsMarker(
		page,
		`.kioku-kernel .ProseMirror > .kk-block:nth-child(${index + 1} of [data-kind='numbered'])`,
		String(number)
	);
}

/** Whether the item at the CSS selector `item` draws `marker` and a period as its lead */
async function showsMarker(page: Page, item: string, marker: string): Promise<boolean> {
	const lead = page.locator(`${item} > .kk-lead`);
	const drawn = await settledShot(lead);
	const written = await page.addStyleTag({
		content: `${item} > .kk-lead::before { content: '${marker}' '.' !important; }`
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

/** Keys pressed during an input method's composition, which a menu or field leaves to the input method */
async function composingKeys(
	page: Page,
	keys: string[],
	init: { isComposing?: boolean; keyCode?: number }
): Promise<void> {
	await page.evaluate(
		([keys, init]) => {
			const target = document.activeElement;
			target?.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
			for (const key of keys) {
				target?.dispatchEvent(
					new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
				);
			}
			target?.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
		},
		[keys, init] as const
	);
}
