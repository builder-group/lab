import { expect, rowTitles, sidebar, test } from './test';

test.describe('databases', () => {
	test('should show rows, filter by view and sort from a column header', async ({
		page,
		workspace
	}) => {
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByRole('heading', { name: 'Reading list' })).toBeVisible();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await expect
			.poll(async () => (await rowTitles(page)).sort())
			.toEqual(['Four Thousand Weeks', 'Piranesi', 'The Dispossessed']);

		// The Finished view filters on Status is Done
		await page.getByRole('button', { name: 'Finished' }).click();
		await expect(page.getByLabel('1 of 3 pages', { exact: true })).toBeVisible();
		await expect.poll(() => rowTitles(page)).toEqual(['Piranesi']);

		await page.getByRole('button', { name: 'All books' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Sort descending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['Piranesi', 'The Dispossessed', 'Four Thousand Weeks']);

		// Empty values sort last either way, like Notion
		await page.getByRole('columnheader', { name: 'Rating' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Sort ascending' }).click();
		await expect
			.poll(() => rowTitles(page))
			.toEqual(['The Dispossessed', 'Piranesi', 'Four Thousand Weeks']);

		// Views are saved in database.yaml, so they are versioned and agents can read them
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toMatch(/- name: All books\n\s+sort:\n\s+- property: Rating\n\s+order: ascending/);
	});

	test('should resize a column by dragging its edge and keep the width in the view’s lines', async ({
		page,
		workspace
	}) => {
		const file = 'Reading list/database.yaml';
		const before = await workspace.read(file);
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		await expect(page.getByLabel('3 pages', { exact: true })).toBeVisible();

		const edge = page.getByRole('separator', { name: 'Resize Author' });
		const width = Number(await edge.getAttribute('aria-valuenow'));
		const box = await edge.boundingBox();
		if (box == null) {
			throw new Error('The column edge is not on screen');
		}
		const drag = async (dx: number): Promise<void> => {
			const at = (await edge.boundingBox()) ?? box;
			await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
			await page.mouse.down();
			await page.mouse.move(at.x + at.width / 2 + dx, at.y + at.height / 2, { steps: 5 });
			await page.mouse.up();
		};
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
		const file = 'Reading list/database.yaml';
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();
		const headers = page.getByRole('columnheader');
		await expect(headers).toHaveText([/Name/, /Status/, /Author/, /Rating/, /.*/]);
		const centerOf = async (name: string): Promise<{ x: number; y: number }> => {
			const box = await page.getByRole('columnheader', { name, exact: true }).boundingBox();
			if (box == null) {
				throw new Error(`${name} is not on screen`);
			}
			return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
		};
		const carry = async (name: string, to: { x: number; y: number }): Promise<void> => {
			const from = await centerOf(name);
			await page.mouse.move(from.x, from.y);
			await page.mouse.down();
			await page.mouse.move(to.x, to.y, { steps: 8 });
		};

		// Escape puts it back, writing nothing
		const status = await centerOf('Status');
		await carry('Rating', { x: status.x - 20, y: status.y });
		await page.keyboard.press('Escape');
		await page.mouse.up();
		await expect(headers).toHaveText([/Name/, /Status/, /Author/, /Rating/, /.*/]);
		await expect(page.getByRole('dialog')).toHaveCount(0);

		// Dropped before Status, the view keeps the order in its columns
		await carry('Rating', { x: status.x - 20, y: status.y });
		await page.mouse.up();
		await expect(headers).toHaveText([/Name/, /Rating/, /Status/, /Author/, /.*/]);
		await expect
			.poll(() => workspace.read(file))
			.toMatch(/- name: All books\n {4}columns:\n {6}- Rating\n {6}- Status\n {6}- Author\n/);
		// The drop's click opens no menu
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('should scroll a wide table sideways with the Name column pinned', async ({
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

		// The right edge fades while columns are out of view
		await expect(grid).toHaveAttribute('data-overflow-end', '');
		await grid.hover();
		await page.mouse.wheel(300, 0);
		await expect.poll(() => x(stage)).toBeLessThan(stageBefore - 100);
		expect(await x(name)).toBe(nameBefore);
		await expect(grid).toHaveAttribute('data-scrolled', '');
		// At the end the fade leaves, so Add a property reads and can be clicked
		await grid
			.locator('[data-slot="table-scroll"]')
			.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
		await expect(grid).not.toHaveAttribute('data-overflow-end');
		expect(await x(name)).toBe(nameBefore);
		await grid.getByRole('button', { name: 'Add a property' }).click();
		await expect(page.getByRole('textbox', { name: 'New property name' })).toBeVisible();
	});

	test('should run a full-page database’s table to the window’s edge, as Notion’s, with its toolbar in the column', async ({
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
		expect(await rows.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
		await expect(grid).not.toHaveAttribute('data-overflow-end');
		// A link shows its site, the whole address on hover
		const link = grid.getByRole('row').filter({ hasText: 'Newsletter' }).getByText('example.com');
		await expect(link).toHaveText('example.com');
		await link.hover();
		await expect(page.getByText('https://example.com/newsletter')).toBeVisible();
	});

	test('should give two options of a property different colors', async ({ page, playground }) => {
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Projects' }).click();
		const newsletter = page.getByRole('row').filter({ hasText: 'Newsletter' });
		const fill = (name: string): Promise<string> =>
			newsletter
				.getByText(name, { exact: true })
				.evaluate(
					(label) => getComputedStyle(label.closest('[data-slot="badge"]') ?? label).backgroundColor
				);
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
		'---\n# Picked up at the station\nRating: 4 # out of 5\nAuthor: "Ursula K. Le Guin"\nTags:\n  - Fiction # the genre\n  - Space\nStatus: Reading # since May\nsource: notion\n---\n\nThe ansible chapter is the one to reread.\n';
	const ROW = 'Reading list/The Dispossessed.md';

	test('should keep comments and order byte for byte when a cell or a page property changes', async ({
		page,
		workspace
	}) => {
		await workspace.write(ROW, DISPOSSESSED);
		workspace.commit();
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();

		const row = page.getByRole('row').filter({ hasText: 'The Dispossessed' });
		await row.locator('[data-property="Author"]').click();
		await page.keyboard.type('Le Guin');
		await page.keyboard.press('Enter');
		const edited = DISPOSSESSED.replace('"Ursula K. Le Guin"', '"Le Guin"');
		await expect.poll(() => workspace.read(ROW)).toBe(edited);

		// The row's page writes its properties the same way
		await page
			.getByRole('grid', { name: 'Pages' })
			.getByRole('button', { name: 'The Dispossessed' })
			.click();
		// It opens in a side peek beside the table, like Notion's
		const peek = page.getByRole('complementary', { name: 'Side peek' });
		await expect(peek.getByRole('textbox', { name: 'Page title' })).toHaveValue('The Dispossessed');
		await peek.locator('[data-property="Rating"]').click();
		await page.keyboard.type('5');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read(ROW))
			.toBe(edited.replace('Rating: 4 # out of 5', 'Rating: 5 # out of 5'));
		await expect(peek.locator('[data-property="Rating"]')).toContainText('5');
	});

	test('should rename a property and an option in every row, changing only those lines', async ({
		page,
		workspace
	}) => {
		await workspace.write(ROW, DISPOSSESSED);
		workspace.commit();
		const rows = ['Piranesi', 'Four Thousand Weeks', 'The Dispossessed'].map(
			(title) => `Reading list/${title}.md`
		);
		const before = await Promise.all(rows.map((path) => workspace.read(path)));
		const now = (): Promise<string[]> => Promise.all(rows.map((path) => workspace.read(path)));
		await workspace.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'Reading list' }).click();

		await page.getByRole('columnheader', { name: 'Status' }).getByRole('button').click();
		await page.getByRole('textbox', { name: 'Property name', exact: true }).fill('Stage');
		await page.keyboard.press('Enter');
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toContain('- name: Stage');
		const renamed = before.map((text) => text.replace('\nStatus:', '\nStage:'));
		await expect.poll(now).toEqual(renamed);
		await page.keyboard.press('Escape');

		await page.getByRole('columnheader', { name: 'Stage' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Edit property' }).click();
		await page.getByRole('button', { name: 'Edit Reading' }).click();
		const option = page.getByRole('textbox', { name: 'Option name' });
		await option.fill('Started');
		await option.press('Enter');
		await expect
			.poll(() => workspace.read('Reading list/database.yaml'))
			.toContain('options: [To read, Started, Done]');
		await expect
			.poll(now)
			.toEqual(renamed.map((text) => text.replace('Stage: Reading', 'Stage: Started')));
		await page.keyboard.press('Escape');
		await expect(page.getByRole('row').filter({ hasText: 'The Dispossessed' })).toContainText(
			'Started'
		);
	});

	test('should rename an option inside block lists, keeping the other items', async ({
		page,
		playground
	}) => {
		const rows = ['Ada Example', 'Bo Sample', 'Cleo Writer'].map((name) => `People/${name}.md`);
		const before = await Promise.all(rows.map((path) => playground.read(path)));
		await playground.open(page);
		await sidebar(page).getByRole('treeitem', { name: 'People', exact: true }).click();
		await page.getByRole('columnheader', { name: 'Tags' }).getByRole('button').click();
		await page.getByRole('button', { name: 'Edit property' }).click();
		await page.getByRole('button', { name: 'Edit Mentor' }).click();
		const option = page.getByRole('textbox', { name: 'Option name' });
		await option.fill('Advisor');
		await option.press('Enter');
		await expect
			.poll(() => Promise.all(rows.map((path) => playground.read(path))))
			.toEqual(before.map((text) => text.replace('  - Mentor\n', '  - Advisor\n')));
		expect(before[0]).toContain('  - Mentor\n');
	});
});
